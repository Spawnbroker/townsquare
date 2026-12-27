export default function cssImageUrl(imagePath) {
  const normalizedPath = String(imagePath).replace(/\\/g, "/");
  const escapedPath = normalizedPath.replace(/"/g, '\\"');

  return `url("${escapedPath}")`;
}
