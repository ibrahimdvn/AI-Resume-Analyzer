export function cropGeometry(width, height, zoom, horizontal, vertical, size = 280) {
  const scale = Math.max(size / width, size / height) * zoom
  const drawnWidth = width * scale
  const drawnHeight = height * scale
  return {
    x: (size - drawnWidth) / 2 + (horizontal / 100) * (drawnWidth - size) / 2,
    y: (size - drawnHeight) / 2 + (vertical / 100) * (drawnHeight - size) / 2,
    width: drawnWidth,
    height: drawnHeight,
  }
}
