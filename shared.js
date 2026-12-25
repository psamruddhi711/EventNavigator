export const categories = [
  "Technology",
  "Music",
  "Art",
  "Sports",
  "Business",
  "Community",
];
export function distance([a, b], [c, d]) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((a - c) * rad) / 2) ** 2 +
    Math.cos(a * rad) * Math.cos(c * rad) * Math.sin(((b - d) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
