// 1 ミリ秒ごとの計算結果を、少ない鍵点の 3 次エルミート曲線にまとめる。
// 放物運動は 1 区間で厳密に表せ、衝突の瞬間は区間の切れ目になるので角が丸まらない。

/**
 * data: Float64Array(n*dim) 等間隔(dt=1)の標本。tol: 許容誤差
 * 戻り値 { t:[標本番号], v:[値], a:[区間の始点側の傾き], b:[区間の終点側の傾き] }(傾きは標本 1 つあたり)
 */
export function fitHermite(data, dim, tol) {
  const n = data.length / dim, tol2 = tol * tol;
  const T = [0], A = [], B = [];
  const a = new Float64Array(dim), b = new Float64Array(dim);
  const tangents = (i, j) => {
    const L = j - i;
    for (let k = 0; k < dim; k++) {
      const p0 = data[i * dim + k], p1 = data[(i + 1) * dim + k], q0 = data[j * dim + k], q1 = data[(j - 1) * dim + k];
      if (L === 1) { a[k] = b[k] = p1 - p0; continue; }
      const p2 = data[(i + 2) * dim + k], q2 = data[(j - 2) * dim + k];
      a[k] = (-3 * p0 + 4 * p1 - p2) / 2;
      b[k] = (3 * q0 - 4 * q1 + q2) / 2;
    }
  };
  const ok = (i, j) => {
    const L = j - i;
    tangents(i, j);
    if (L === 1) return true;
    const stride = L > 200 ? Math.floor(L / 100) : 1;
    for (let m = i + 1; m < j; m += stride) {
      const u = (m - i) / L, u2 = u * u, u3 = u2 * u;
      const h00 = 2 * u3 - 3 * u2 + 1, h10 = (u3 - 2 * u2 + u) * L, h01 = 3 * u2 - 2 * u3, h11 = (u3 - u2) * L;
      let e = 0;
      for (let k = 0; k < dim; k++) {
        const d = h00 * data[i * dim + k] + h10 * a[k] + h01 * data[j * dim + k] + h11 * b[k] - data[m * dim + k];
        e += d * d;
      }
      if (e > tol2) return false;
    }
    return true;
  };
  let i = 0;
  while (i < n - 1) {
    let good = i + 1, step = 1, bad = n;
    while (good + step < n && ok(i, good + step)) { good += step; step *= 2; }
    bad = Math.min(n, good + step);
    if (good < n - 1 && bad === n && ok(i, n - 1)) good = n - 1;
    while (bad - good > 1) { const m = (good + bad) >> 1; if (ok(i, m)) good = m; else bad = m; }
    ok(i, good);
    A.push(...a); B.push(...b); T.push(good);
    i = good;
  }
  const V = [];
  for (const m of T) for (let k = 0; k < dim; k++) V.push(data[m * dim + k]);
  return { t: T, v: V, a: A, b: B };
}

/** 折れ線近似(温度や巻物の長さなど、ゆっくり変わる量) */
export function fitLinear(data, tol) {
  const n = data.length, T = [0];
  let i = 0;
  const ok = (i, j) => { for (let m = i + 1; m < j; m++) if (Math.abs(data[i] + ((data[j] - data[i]) * (m - i)) / (j - i) - data[m]) > tol) return false; return true; };
  while (i < n - 1) {
    let good = i + 1, step = 1;
    while (good + step < n && ok(i, good + step)) { good += step; step *= 2; }
    let bad = Math.min(n, good + step);
    while (bad - good > 1) { const m = (good + bad) >> 1; if (ok(i, m)) good = m; else bad = m; }
    T.push(good); i = good;
  }
  return { t: T, v: T.map((m) => data[m]) };
}
