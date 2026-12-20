# Step 3 of making the matcher: a small network (features -> H -> one score per doodle kind),
# learned from the features of step 2, written to public/matcher.bin with 8-bit weights.
# Run: python3 tools/matcher/train.py   (needs numpy)
#
# public/matcher.bin: "SKM1", then D, H, C as 16-bit numbers and 2 bytes of padding, then
# float32 s1[H], b1[H], s2[C], b2[C], then int8 W1[D*H] (row d, column h) and W2[H*C].
# A weight is its int8 times the scale of its column. The input is the features times sqrt(D).
import os, re, sys, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
H, EPOCHS = 384, 14
D = int(open(f"{HERE}/out/dim.txt").read())

def load(k):
    f = np.fromfile(f"{HERE}/out/feat_{k}.f32", dtype=np.float32).reshape(-1, D)
    y = np.fromfile(f"{HERE}/out/lab_{k}.u16", dtype=np.uint16).astype(np.int64)
    return f * np.float32(D ** 0.5), y

Xtr, ytr = load("train"); Xte, yte = load("test"); Xbad, ybad = load("bad")
src = open(f"{ROOT}/src/shared/doodles.ts", encoding="utf8").read()
rows = re.findall(r'^\s*\["([^"]+)", \[([^\]]*)\], \[([^\]]*)\], (\d)\]', src, re.M)
C = len(rows)
assert C == ytr.max() + 1

# Kinds that share an answer (a mug is also a cup) count as the same.
def fold(s):
    s = s.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    return re.sub("[^a-z0-9]", "", s)
ans = [set(fold(a) for a in re.findall(r'"([^"]+)"', r[1])) | set("de:" + fold(a) for a in re.findall(r'"([^"]+)"', r[2])) for r in rows]
same = np.array([[bool(ans[i] & ans[j]) for j in range(C)] for i in range(C)])

def ranks(S, y):
    t = S[np.arange(len(y)), y][:, None]
    return ((S > t) & ~same[y]).sum(1)

def report(name, S, y):
    r = ranks(S, y)
    print(f"{name}: top1 {np.mean(r < 1):.3f} top3 {np.mean(r < 3):.3f} top5 {np.mean(r < 5):.3f} top10 {np.mean(r < 10):.3f}", flush=True)

rng = np.random.default_rng(1)
W1 = rng.normal(0, np.sqrt(2 / D), (D, H)).astype(np.float32); b1 = np.zeros(H, np.float32)
W2 = rng.normal(0, np.sqrt(2 / H), (H, C)).astype(np.float32); b2 = np.zeros(C, np.float32)
P = [W1, b1, W2, b2]
m = [np.zeros_like(p) for p in P]; v = [np.zeros_like(p) for p in P]
step, B, LR, WD, DROP = 0, 256, 2e-3, 1e-5, 0.2
for ep in range(EPOCHS):
    t0 = time.time()
    lr = LR * 0.5 * (1 + np.cos(np.pi * ep / EPOCHS))
    idx = rng.permutation(len(Xtr))
    for s in range(0, len(idx), B):
        bi = idx[s:s + B]; x = Xtr[bi]; y = ytr[bi]
        h = x @ P[0] + P[1]; hr = np.maximum(h, 0)
        mask = (rng.random(hr.shape) > DROP) / (1 - DROP); hr = hr * mask
        z = hr @ P[2] + P[3]
        z -= z.max(1, keepdims=True); e = np.exp(z); g = e / e.sum(1, keepdims=True)
        g[np.arange(len(y)), y] -= 1; g /= len(y)
        gh = (g @ P[2].T) * mask * (h > 0)
        G = [x.T @ gh, gh.sum(0), hr.T @ g, g.sum(0)]
        step += 1
        for i, (p, gg) in enumerate(zip(P, G)):
            if p.ndim == 2: gg = gg + WD * p
            m[i] = 0.9 * m[i] + 0.1 * gg; v[i] = 0.999 * v[i] + 0.001 * gg * gg
            p -= lr * (m[i] / (1 - 0.9 ** step)) / (np.sqrt(v[i] / (1 - 0.999 ** step)) + 1e-8)
    print(f"epoch {ep} {time.time() - t0:.0f}s", flush=True)

def run(Q, X):
    return np.maximum(X @ Q[0] + Q[1], 0) @ Q[2] + Q[3]
report("float test", run(P, Xte), yte)

def q8(W):
    s = np.abs(W).max(0) / 127 + 1e-12
    return np.clip(np.round(W / s), -127, 127).astype(np.int8), s.astype(np.float32)
q1, s1 = q8(P[0]); q2, s2 = q8(P[2])
Q = [q1.astype(np.float32) * s1, P[1], q2.astype(np.float32) * s2, P[3]]
St = run(Q, Xte); Sb = run(Q, Xbad)
report("8-bit test", St, yte); report("8-bit unrecognised", Sb, ybad)

# How sure the network is of the right kind, for setting the stars (see match.ts).
def prob(S, y):
    S = S - S.max(1, keepdims=True); e = np.exp(S); p = e / e.sum(1, keepdims=True)
    return (p * same[y]).sum(1)
for name, S, y in (("test", St, yte), ("unrecognised", Sb, ybad)):
    p = prob(S, y)
    print(name, "share of the right kind, quartiles:", np.round(np.percentile(p, [10, 25, 50, 75, 90]), 3))

with open(f"{ROOT}/public/matcher.bin", "wb") as f:
    f.write(b"SKM1"); f.write(np.array([D, H, C, 0], np.uint16).tobytes())
    for a in (s1, P[1], s2, P[3]): f.write(a.astype(np.float32).tobytes())
    f.write(q1.tobytes()); f.write(q2.tobytes())
np.savez(f"{HERE}/out/eval.npz", St=St, yte=yte, Sb=Sb, ybad=ybad, same=same)
print("written", os.path.getsize(f"{ROOT}/public/matcher.bin"), "bytes")
