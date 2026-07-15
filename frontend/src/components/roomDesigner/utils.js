export const generateLabels = (start, count) => {
  const labels = [];
  if (!start || count <= 0) return labels;

  const isNumeric = /^\d+$/.test(start);
  if (isNumeric) {
    const n = parseInt(start, 10);
    for (let i = 0; i < count; i++) labels.push(String(n + i));
    return labels;
  }

  const prefixMatch = start.match(/^(.+?)(\d+)$/);
  if (prefixMatch) {
    const prefix = prefixMatch[1];
    const n = parseInt(prefixMatch[2], 10);
    for (let i = 0; i < count; i++) labels.push(`${prefix}${n + i}`);
    return labels;
  }

  const charCode = start.toUpperCase().charCodeAt(0);
  for (let i = 0; i < count; i++) {
    const idx = charCode - 65 + i;
    if (idx < 26) {
      labels.push(String.fromCharCode(65 + idx));
    } else {
      labels.push(
        String.fromCharCode(65 + Math.floor(idx / 26) - 1) +
        String.fromCharCode(65 + (idx % 26))
      );
    }
  }
  return labels;
};

export const fillSeries = (startLabel, count) => {
  const labels = [startLabel];
  if (count <= 1) return labels;

  const m = startLabel.match(/^(.*?)(\d+)$/);
  if (m) {
    const prefix = m[1];
    const num = parseInt(m[2], 10);
    for (let i = 1; i < count; i++) labels.push(`${prefix}${num + i}`);
    return labels;
  }

  if (/^[A-Z]$/i.test(startLabel)) {
    const code = startLabel.toUpperCase().charCodeAt(0);
    for (let i = 1; i < count; i++) {
      const idx = code - 65 + i;
      if (idx < 26) labels.push(String.fromCharCode(65 + idx));
      else labels.push(String.fromCharCode(65 + Math.floor(idx / 26) - 1) + String.fromCharCode(65 + (idx % 26)));
    }
    return labels;
  }

  for (let i = 1; i < count; i++) labels.push(`${startLabel}${i + 1}`);
  return labels;
};

export const uid = () => `el_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
