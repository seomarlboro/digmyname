/**
 * The higher of two x.y.z versions. The npm registry can go on answering with
 * the previous release for a while after a publish; a build made in that time
 * must not put an older version on the site than the one already committed.
 */
export function newerVersion(a: string, b: string): string {
  const parts = (v: string) => v.split(/[.-]/, 3).map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? a : b;
  return a;
}
