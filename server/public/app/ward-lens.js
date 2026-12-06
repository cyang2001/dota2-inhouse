export function lensPosition(x, y, size, viewportWidth, viewportHeight, tooltip) {
  const edge = 4;
  const gap = 18;
  if (size > viewportWidth - 2 * edge || size > viewportHeight - 2 * edge) return null;
  const candidates = [
    [x + gap, y - size / 2], [x - size - gap, y - size / 2],
    [x - size / 2, y + gap], [x - size / 2, y - size - gap],
  ];
  for (const [left, top] of candidates) {
    const l = Math.max(edge, Math.min(left, viewportWidth - size - edge));
    const t = Math.max(edge, Math.min(top, viewportHeight - size - edge));
    if (x + edge > l && x - edge < l + size && y + edge > t && y - edge < t + size) continue;
    if (tooltip && l < tooltip.right + edge && l + size + edge > tooltip.left &&
        t < tooltip.bottom + edge && t + size + edge > tooltip.top) continue;
    return { left: l, top: t };
  }
  return null;
}

export function addWardLens(root, image, canvas) {
  const lens = document.createElement('canvas');
  lens.className = 'ward-lens';
  lens.width = lens.height = 440;
  lens.hidden = true;
  lens.setAttribute('aria-hidden', 'true');
  root.append(lens);
  const context = lens.getContext('2d');
  const hide = () => { lens.hidden = true; };

  canvas.addEventListener('pointerleave', hide);
  canvas.addEventListener('pointercancel', hide);
  return (event, tooltip) => {
    if (event.pointerType === 'touch' || !image.naturalWidth) return hide();
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    lens.hidden = false;
    const width = lens.offsetWidth;
    const position = lensPosition(event.clientX, event.clientY, width,
      document.documentElement.clientWidth, document.documentElement.clientHeight, tooltip);
    if (!position) return hide();
    lens.style.left = `${position.left}px`;
    lens.style.top = `${position.top}px`;
    const size = lens.width;
    const scale = box.width * 2.7 / width * size;
    const offsetX = size / 2 - x * scale;
    const offsetY = size / 2 - y * scale;
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.fillStyle = '#101722';
    context.fillRect(0, 0, size, size);
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side,
      offsetX, offsetY, scale, scale);
    context.drawImage(canvas, offsetX, offsetY, scale, scale);
    context.beginPath();
    context.arc(size / 2, size / 2, 8, 0, Math.PI * 2);
    context.strokeStyle = '#fff';
    context.lineWidth = 2;
    context.stroke();
  };
}
