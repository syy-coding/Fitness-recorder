/**
 * Interactive Apple-Health-Inspired Pure SVG Charts (Zero-Build Vanilla ESM)
 *
 * All charts adapt to CSS custom properties (light & dark themes) with safe fallbacks,
 * use crisp tabular-nums typography, viewBox responsiveness, touch-friendly hit areas,
 * and safe DOM construction (no untrusted innerHTML interpolation).
 */

import { kgToLb } from './calculator.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FONT_STACK = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "PingFang SC", "Hiragino Sans GB", sans-serif';

let chartUidCounter = 0;
function nextUid(prefix) {
  chartUidCounter += 1;
  return `${prefix}-${chartUidCounter}`;
}

function createSvgEl(tag, attrs = {}, textContent = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val !== undefined && val !== null) {
      el.setAttribute(key, String(val));
    }
  }
  if (textContent !== null && textContent !== undefined) {
    el.textContent = String(textContent);
  }
  return el;
}

function formatInt(num) {
  const safe = Math.round(Number(num) || 0);
  return safe.toLocaleString('zh-CN');
}

function formatCompactKcal(num) {
  const val = Math.round(Number(num) || 0);
  if (val >= 10000) return `${(val / 1000).toFixed(1)}k`;
  return String(val);
}

function formatShortDate(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return '';
  const match = /^\d{4}-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (match) {
    return `${Number(match[1])}/${Number(match[2])}`;
  }
  return dateStr.slice(0, 6);
}

function parseDateMs(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return NaN;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (match) {
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return Date.parse(dateStr);
}

/**
 * Generates an SVG path for a bar with rounded top corners and flat bottom.
 */
function buildTopRoundedBarPath(x, y, width, height, radius) {
  if (height <= 0 || width <= 0) return '';
  const r = Math.min(radius, width / 2, height);
  const bottom = y + height;
  const right = x + width;
  return [
    `M ${x.toFixed(2)} ${bottom.toFixed(2)}`,
    `L ${x.toFixed(2)} ${(y + r).toFixed(2)}`,
    `Q ${x.toFixed(2)} ${y.toFixed(2)} ${(x + r).toFixed(2)} ${y.toFixed(2)}`,
    `L ${(right - r).toFixed(2)} ${y.toFixed(2)}`,
    `Q ${right.toFixed(2)} ${y.toFixed(2)} ${right.toFixed(2)} ${(y + r).toFixed(2)}`,
    `L ${right.toFixed(2)} ${bottom.toFixed(2)}`,
    'Z'
  ].join(' ');
}

/**
 * Monotone cubic interpolation (Fritsch-Carlson) for smooth health trend curves
 * that never overshoot real data extrema.
 */
function buildMonotonePath(points) {
  if (!points || points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)} L ${points[1].x.toFixed(2)} ${points[1].y.toFixed(2)}`;
  }

  const n = points.length;
  const dx = new Array(n - 1);
  const dy = new Array(n - 1);
  const slopes = new Array(n - 1);

  for (let i = 0; i < n - 1; i += 1) {
    dx[i] = points[i + 1].x - points[i].x;
    dy[i] = points[i + 1].y - points[i].y;
    slopes[i] = dx[i] !== 0 ? dy[i] / dx[i] : 0;
  }

  const tangents = new Array(n);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i += 1) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]);
    }
  }

  const commands = [`M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`];
  for (let i = 0; i < n - 1; i += 1) {
    const segDx = dx[i] / 3;
    const cp1x = points[i].x + segDx;
    const cp1y = points[i].y + tangents[i] * segDx;
    const cp2x = points[i + 1].x - segDx;
    const cp2y = points[i + 1].y - tangents[i + 1] * segDx;
    commands.push(
      `C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)} ${cp2x.toFixed(2)} ${cp2y.toFixed(2)} ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`
    );
  }
  return commands.join(' ');
}

function computeNiceMax(rawMax) {
  const safeMax = Math.max(500, Number(rawMax) || 500);
  const padded = safeMax * 1.14;
  if (padded <= 1200) return Math.ceil(padded / 200) * 200;
  if (padded <= 3000) return Math.ceil(padded / 500) * 500;
  return Math.ceil(padded / 1000) * 1000;
}

function computeNiceRange(minVal, maxVal, isLb) {
  const minSpan = isLb ? 4 : 2;
  let lo = minVal;
  let hi = maxVal;
  if (hi - lo < minSpan) {
    const mid = (hi + lo) / 2;
    lo = mid - minSpan / 2;
    hi = mid + minSpan / 2;
  }

  const span = hi - lo;
  const pad = span * 0.18;
  lo = Math.max(0, lo - pad);
  hi += pad;

  const rawStep = (hi - lo) / 4;
  const stepChoices = [0.2, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50];
  let step = stepChoices.find((s) => s >= rawStep) || Math.ceil(rawStep / 10) * 10;

  const niceMin = Math.max(0, Math.floor(lo / step) * step);
  const niceMax = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = niceMin; v <= niceMax + step * 0.01; v += step) {
    ticks.push(Math.round(v * 10) / 10);
  }
  if (ticks.length > 6) {
    // Keep chart clean with at most 5-6 horizontal gridlines
    step *= 2;
    const trimmed = [];
    const tMin = Math.max(0, Math.floor(lo / step) * step);
    const tMax = Math.ceil(hi / step) * step;
    for (let v = tMin; v <= tMax + step * 0.01; v += step) {
      trimmed.push(Math.round(v * 10) / 10);
    }
    return { min: trimmed[0], max: trimmed[trimmed.length - 1], ticks: trimmed };
  }
  return { min: niceMin, max: niceMax, ticks };
}

/**
 * 1. Animated SVG Circular Calorie Progress Ring
 */
export function renderCalorieRing(containerEl, { consumed = 0, target = 0, remaining, status } = {}) {
  if (!containerEl) return;

  const safeConsumed = Math.max(0, Number(consumed) || 0);
  const safeTarget = Math.max(0, Number(target) || 0);
  const numericRemaining = Number.isFinite(Number(remaining))
    ? Number(remaining)
    : safeTarget - safeConsumed;

  const isOver = safeTarget > 0 ? safeConsumed > safeTarget : numericRemaining < 0;
  const displayAmount = isOver
    ? Math.round(safeTarget > 0 ? safeConsumed - safeTarget : Math.abs(numericRemaining))
    : Math.max(0, Math.round(safeTarget > 0 ? safeTarget - safeConsumed : numericRemaining));

  const ratio = safeTarget > 0 ? safeConsumed / safeTarget : 0;
  let resolvedStatus = status;
  if (resolvedStatus !== 'under' && resolvedStatus !== 'near' && resolvedStatus !== 'over') {
    resolvedStatus = ratio > 1 ? 'over' : ratio >= 0.9 ? 'near' : 'under';
  }
  if (isOver) {
    resolvedStatus = 'over';
  }

  const palette = {
    under: {
      start: '#10b981',
      end: '#14b8a6',
      textColor: 'var(--text-primary, #0f172a)',
      labelColor: 'var(--text-secondary, #475569)',
      glow: 'rgba(16, 185, 129, 0.22)'
    },
    near: {
      start: '#f59e0b',
      end: '#f97316',
      textColor: 'var(--text-primary, #0f172a)',
      labelColor: 'var(--warn, #d97706)',
      glow: 'rgba(245, 158, 11, 0.24)'
    },
    over: {
      start: '#ef4444',
      end: '#f43f5e',
      textColor: 'var(--danger, #ef4444)',
      labelColor: 'var(--danger, #ef4444)',
      glow: 'rgba(239, 68, 68, 0.25)'
    }
  }[resolvedStatus];

  const size = 220;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 86;
  const strokeWidth = 16;
  const circumference = 2 * Math.PI * radius;
  const clampedProgress = Math.min(1, Math.max(0, ratio));
  const targetOffset = circumference * (1 - clampedProgress);

  const prevOffsetRaw = Number(containerEl.dataset.ringOffset);
  const startOffset = Number.isFinite(prevOffsetRaw) ? prevOffsetRaw : circumference;
  containerEl.dataset.ringOffset = String(targetOffset);

  const gradId = nextUid('cal-ring-grad');
  const statusLabel = isOver ? '已超出' : '还可摄入';
  const ariaLabel = `今日热量进度：已摄入 ${formatInt(safeConsumed)} 千卡，目标 ${formatInt(safeTarget)} 千卡，${statusLabel} ${formatInt(displayAmount)} 千卡`;

  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${size} ${size}`,
    width: '100%',
    role: 'img',
    'aria-label': ariaLabel
  });
  svg.style.display = 'block';
  svg.style.maxWidth = '220px';
  svg.style.margin = '0 auto';
  svg.style.overflow = 'visible';

  const defs = createSvgEl('defs');
  const grad = createSvgEl('linearGradient', {
    id: gradId,
    x1: '0%',
    y1: '0%',
    x2: '100%',
    y2: '100%'
  });
  grad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': palette.start }));
  grad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': palette.end }));
  defs.appendChild(grad);
  svg.appendChild(defs);

  // Subtle decorative inner hairline ring
  svg.appendChild(
    createSvgEl('circle', {
      cx,
      cy,
      r: radius - 14,
      fill: 'none',
      stroke: 'var(--border, rgba(15, 23, 42, 0.08))',
      'stroke-width': '1'
    })
  );

  // Background track
  svg.appendChild(
    createSvgEl('circle', {
      cx,
      cy,
      r: radius,
      fill: 'none',
      stroke: 'var(--border-strong, rgba(15, 23, 42, 0.14))',
      'stroke-width': strokeWidth,
      'stroke-opacity': '0.72'
    })
  );

  // Soft outer glow halo when near or over target
  if (clampedProgress > 0.01) {
    svg.appendChild(
      createSvgEl('circle', {
        cx,
        cy,
        r: radius,
        fill: 'none',
        stroke: palette.glow,
        'stroke-width': strokeWidth + 6,
        'stroke-dasharray': circumference.toFixed(2),
        'stroke-dashoffset': targetOffset.toFixed(2),
        'stroke-linecap': 'round',
        transform: `rotate(-90 ${cx} ${cy})`
      })
    );
  }

  // Animated progress arc
  const progressCircle = createSvgEl('circle', {
    cx,
    cy,
    r: radius,
    fill: 'none',
    stroke: `url(#${gradId})`,
    'stroke-width': strokeWidth,
    'stroke-linecap': clampedProgress > 0.005 ? 'round' : 'butt',
    'stroke-dasharray': circumference.toFixed(2),
    'stroke-dashoffset': startOffset.toFixed(2),
    transform: `rotate(-90 ${cx} ${cy})`
  });
  progressCircle.style.transition = 'stroke-dashoffset 0.72s cubic-bezier(0.22, 1, 0.36, 1)';
  svg.appendChild(progressCircle);

  // Center typography
  const topLabel = createSvgEl(
    'text',
    {
      x: cx,
      y: 77,
      'text-anchor': 'middle',
      fill: palette.labelColor,
      'font-size': '13',
      'font-weight': '600',
      'font-family': FONT_STACK
    },
    statusLabel
  );
  svg.appendChild(topLabel);

  const formattedNumber = formatInt(displayAmount);
  const mainFontSize = formattedNumber.length >= 6 ? 31 : formattedNumber.length >= 5 ? 35 : 40;
  const mainNumber = createSvgEl(
    'text',
    {
      x: cx,
      y: 121,
      'text-anchor': 'middle',
      fill: palette.textColor,
      'font-size': mainFontSize,
      'font-weight': '700',
      'letter-spacing': '-0.03em',
      'font-family': FONT_STACK
    },
    formattedNumber
  );
  mainNumber.style.fontVariantNumeric = 'tabular-nums';
  svg.appendChild(mainNumber);

  const unitText = createSvgEl(
    'text',
    {
      x: cx,
      y: 140,
      'text-anchor': 'middle',
      fill: 'var(--text-muted, #64748b)',
      'font-size': '12',
      'font-weight': '500',
      'font-family': FONT_STACK
    },
    'kcal'
  );
  svg.appendChild(unitText);

  const subLabelText = safeTarget > 0
    ? `目标 ${formatInt(safeTarget)} kcal`
    : '尚未设置每日目标';
  const subLabel = createSvgEl(
    'text',
    {
      x: cx,
      y: 162,
      'text-anchor': 'middle',
      fill: 'var(--text-muted, #64748b)',
      'font-size': '11.5',
      'font-weight': '500',
      'font-family': FONT_STACK
    },
    subLabelText
  );
  subLabel.style.fontVariantNumeric = 'tabular-nums';
  svg.appendChild(subLabel);

  containerEl.replaceChildren(svg);

  // Trigger smooth transition on next animation frame
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        progressCircle.setAttribute('stroke-dashoffset', targetOffset.toFixed(2));
      });
    });
  } else {
    progressCircle.setAttribute('stroke-dashoffset', targetOffset.toFixed(2));
  }
}

/**
 * 2. Responsive Interactive Weekly Calorie Bar Chart
 */
export function renderWeeklyBarChart(containerEl, { days = [], selectedDate = '', onSelectDate } = {}) {
  if (!containerEl) return;

  const list = Array.isArray(days) ? days : [];
  const width = 360;
  const height = 196;

  if (list.length === 0) {
    const emptySvg = createSvgEl('svg', {
      viewBox: `0 0 ${width} 140`,
      width: '100%',
      role: 'img',
      'aria-label': '近7天热量对比图：暂无记录'
    });
    emptySvg.style.display = 'block';
    emptySvg.appendChild(
      createSvgEl(
        'text',
        {
          x: width / 2,
          y: 74,
          'text-anchor': 'middle',
          fill: 'var(--text-muted, #64748b)',
          'font-size': '13',
          'font-family': FONT_STACK
        },
        '暂无近期摄入数据'
      )
    );
    containerEl.replaceChildren(emptySvg);
    return;
  }

  const padLeft = 38;
  const padRight = 10;
  const padTop = 26;
  const padBottom = 30;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const baselineY = padTop + plotHeight;

  const maxDataVal = list.reduce((acc, d) => {
    const cal = Math.max(0, Number(d?.calories) || 0);
    const tgt = Math.max(0, Number(d?.target) || 0);
    return Math.max(acc, cal, tgt);
  }, 500);
  const yMax = computeNiceMax(maxDataVal);

  const valueToY = (val) => {
    const clamped = Math.max(0, Math.min(yMax, Number(val) || 0));
    return baselineY - (clamped / yMax) * plotHeight;
  };

  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    role: 'img',
    'aria-label': `近 ${list.length} 天每日热量与目标对比柱状图`
  });
  svg.style.display = 'block';
  svg.style.userSelect = 'none';
  svg.style.webkitUserSelect = 'none';

  // Horizontal grid lines & Y-axis labels (0, mid, max)
  const yTicks = [0, Math.round(yMax / 2), yMax];
  for (const tickVal of yTicks) {
    const y = valueToY(tickVal);
    svg.appendChild(
      createSvgEl('line', {
        x1: padLeft,
        y1: y.toFixed(2),
        x2: width - padRight,
        y2: y.toFixed(2),
        stroke: tickVal === 0
          ? 'var(--border-strong, rgba(15, 23, 42, 0.14))'
          : 'var(--border, rgba(15, 23, 42, 0.08))',
        'stroke-width': tickVal === 0 ? '1.2' : '1'
      })
    );
    const label = createSvgEl(
      'text',
      {
        x: padLeft - 6,
        y: (y + 3.5).toFixed(2),
        'text-anchor': 'end',
        fill: 'var(--text-muted, #64748b)',
        'font-size': '10',
        'font-family': FONT_STACK
      },
      formatCompactKcal(tickVal)
    );
    label.style.fontVariantNumeric = 'tabular-nums';
    svg.appendChild(label);
  }

  const colWidth = plotWidth / list.length;
  const barWidth = Math.max(14, Math.min(28, colWidth * 0.54));

  // Bars layer (rendered beneath target dashed line so target line stays crisp)
  const barsLayer = createSvgEl('g');
  const labelsLayer = createSvgEl('g');

  list.forEach((day, idx) => {
    const date = String(day?.date || '');
    const label = String(day?.label || formatShortDate(date) || `D${idx + 1}`);
    const calories = Math.max(0, Math.round(Number(day?.calories) || 0));
    const target = Math.max(0, Math.round(Number(day?.target) || 0));
    const isSelected = Boolean(selectedDate && date === selectedDate);
    const isEmpty = calories <= 0;
    const isOver = target > 0 && calories > target;

    const colX = padLeft + idx * colWidth;
    const centerX = colX + colWidth / 2;
    const barX = centerX - barWidth / 2;

    const group = createSvgEl('g', {
      role: 'button',
      tabindex: '0',
      'aria-label': `${label}（${date}）：已摄入 ${calories} 千卡，目标 ${target} 千卡${isSelected ? '，当前已选中' : ''}`
    });
    group.style.cursor = typeof onSelectDate === 'function' ? 'pointer' : 'default';

    // Active day column highlight pill
    if (isSelected) {
      group.appendChild(
        createSvgEl('rect', {
          x: (colX + 2).toFixed(2),
          y: (padTop - 8).toFixed(2),
          width: Math.max(8, colWidth - 4).toFixed(2),
          height: (plotHeight + padBottom + 4).toFixed(2),
          rx: '10',
          fill: 'var(--accent-soft, rgba(16, 185, 129, 0.12))'
        })
      );
    }

    // Full-column transparent touch hit target
    group.appendChild(
      createSvgEl('rect', {
        x: colX.toFixed(2),
        y: (padTop - 8).toFixed(2),
        width: colWidth.toFixed(2),
        height: (plotHeight + padBottom + 6).toFixed(2),
        fill: 'transparent'
      })
    );

    // Bar geometry
    const rawHeight = isEmpty ? 4 : Math.max(6, baselineY - valueToY(calories));
    const barY = baselineY - rawHeight;
    const fillColor = isEmpty
      ? 'var(--border-strong, rgba(15, 23, 42, 0.16))'
      : isOver
        ? 'var(--danger, #ef4444)'
        : 'var(--accent, #10b981)';

    const barPath = createSvgEl('path', {
      d: buildTopRoundedBarPath(barX, barY, barWidth, rawHeight, isEmpty ? 2 : 6),
      fill: fillColor,
      opacity: isEmpty ? '0.85' : isSelected ? '1' : '0.84'
    });
    barPath.style.transition = 'opacity 0.2s ease';
    group.appendChild(barPath);

    // Top numeric value on selected bar or compact value on non-empty bars
    if (!isEmpty && (isSelected || list.length <= 7)) {
      const valueText = createSvgEl(
        'text',
        {
          x: centerX.toFixed(2),
          y: Math.max(12, barY - 5).toFixed(2),
          'text-anchor': 'middle',
          fill: isSelected
            ? (isOver ? 'var(--danger, #ef4444)' : 'var(--text-primary, #0f172a)')
            : 'var(--text-muted, #64748b)',
          stroke: 'var(--bg-card, #ffffff)',
          'stroke-width': '3',
          'stroke-linejoin': 'round',
          'paint-order': 'stroke',
          'pointer-events': 'none',
          'font-size': isSelected ? '10' : '9',
          'font-weight': isSelected ? '700' : '500',
          'font-family': FONT_STACK
        },
        formatCompactKcal(calories)
      );
      valueText.style.fontVariantNumeric = 'tabular-nums';
      labelsLayer.appendChild(valueText);
    }

    // X-axis label
    const xLabel = createSvgEl(
      'text',
      {
        x: centerX.toFixed(2),
        y: (baselineY + 17).toFixed(2),
        'text-anchor': 'middle',
        fill: isSelected ? 'var(--accent, #10b981)' : 'var(--text-secondary, #475569)',
        'font-size': '11',
        'font-weight': isSelected ? '700' : '500',
        'font-family': FONT_STACK
      },
      label
    );
    group.appendChild(xLabel);

    if (typeof onSelectDate === 'function' && date) {
      const triggerSelect = () => onSelectDate(date);
      group.addEventListener('click', triggerSelect);
      group.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          triggerSelect();
        }
      });
    }

    barsLayer.appendChild(group);
  });

  svg.appendChild(barsLayer);

  // Dashed target reference line across chart
  const validTargets = list.map((d) => Math.max(0, Number(d?.target) || 0)).filter((t) => t > 0);
  if (validTargets.length > 0) {
    const uniqueTargets = new Set(validTargets.map((t) => Math.round(t)));
    const selectedObj = list.find((d) => d?.date === selectedDate);
    const refTarget = Math.round(
      Number(selectedObj?.target) || validTargets[validTargets.length - 1]
    );

    if (uniqueTargets.size === 1) {
      const ty = valueToY(refTarget);
      svg.appendChild(
        createSvgEl('line', {
          x1: padLeft,
          y1: ty.toFixed(2),
          x2: width - padRight,
          y2: ty.toFixed(2),
          stroke: 'var(--text-secondary, #475569)',
          'stroke-width': '1.4',
          'stroke-dasharray': '5 4',
          'stroke-opacity': '0.78',
          'pointer-events': 'none'
        })
      );

      // Subtle pill badge at top-right of target line
      const tagText = `目标 ${formatInt(refTarget)}`;
      const tagWidth = Math.max(58, tagText.length * 6.5 + 12);
      const tagX = width - padRight - tagWidth;
      const tagY = Math.max(2, ty - 18);
      const badge = createSvgEl('g', { 'pointer-events': 'none' });
      badge.appendChild(
        createSvgEl('rect', {
          x: tagX.toFixed(2),
          y: tagY.toFixed(2),
          width: tagWidth.toFixed(2),
          height: '15',
          rx: '7.5',
          fill: 'var(--bg-card, #ffffff)',
          stroke: 'var(--border-strong, rgba(15, 23, 42, 0.16))',
          'stroke-width': '0.9'
        })
      );
      const badgeLabel = createSvgEl(
        'text',
        {
          x: (tagX + tagWidth / 2).toFixed(2),
          y: (tagY + 10.6).toFixed(2),
          'text-anchor': 'middle',
          fill: 'var(--text-secondary, #475569)',
          'font-size': '9',
          'font-weight': '600',
          'font-family': FONT_STACK
        },
        tagText
      );
      badgeLabel.style.fontVariantNumeric = 'tabular-nums';
      badge.appendChild(badgeLabel);
      svg.appendChild(badge);
    } else {
      // Dynamic daily targets changed mid-week: draw connected stepped dashed line
      const stepParts = [];
      list.forEach((day, idx) => {
        const t = Math.max(0, Number(day?.target) || refTarget);
        const y = valueToY(t);
        const x1 = padLeft + idx * colWidth;
        const x2 = x1 + colWidth;
        stepParts.push(idx === 0 ? `M ${x1.toFixed(2)} ${y.toFixed(2)}` : `L ${x1.toFixed(2)} ${y.toFixed(2)}`);
        stepParts.push(`L ${x2.toFixed(2)} ${y.toFixed(2)}`);
      });
      svg.appendChild(
        createSvgEl('path', {
          d: stepParts.join(' '),
          fill: 'none',
          stroke: 'var(--text-secondary, #475569)',
          'stroke-width': '1.4',
          'stroke-dasharray': '5 4',
          'stroke-opacity': '0.78',
          'pointer-events': 'none'
        })
      );
    }
  }

  svg.appendChild(labelsLayer);
  containerEl.replaceChildren(svg);
}

/**
 * 3. Interactive Weight Trend SVG Chart (Raw Daily Dots + 7-Day Moving Avg Curve + Goal Line)
 */
export function renderWeightTrendChart(
  containerEl,
  { series = [], goalWeightKg = null, unit = 'kg', onSelectPoint } = {}
) {
  if (!containerEl) return;

  const isLb = unit === 'lb';
  const unitLabel = isLb ? 'lb' : 'kg';
  const toDisplay = (kg) => {
    const n = Number(kg);
    if (!Number.isFinite(n) || n <= 0) return null;
    return isLb ? Number(kgToLb(n)) : n;
  };
  const fmtWeight = (val) => (val == null || !Number.isFinite(val) ? '--' : val.toFixed(1));

  const validPoints = (Array.isArray(series) ? series : [])
    .map((item) => {
      const displayWeight = toDisplay(item?.weightKg);
      if (displayWeight === null) return null;
      const displayAvg = toDisplay(item?.movingAvg) ?? displayWeight;
      return {
        raw: item,
        id: item?.id ?? '',
        date: String(item?.date || ''),
        note: String(item?.note || ''),
        weightDisplay: displayWeight,
        avgDisplay: displayAvg,
        timeMs: parseDateMs(item?.date)
      };
    })
    .filter(Boolean);

  const goalDisplay = goalWeightKg != null && Number(goalWeightKg) > 0
    ? toDisplay(goalWeightKg)
    : null;

  const width = 360;
  const height = 224;

  // Empty state (0 points)
  if (validPoints.length === 0) {
    const emptySvg = createSvgEl('svg', {
      viewBox: `0 0 ${width} 170`,
      width: '100%',
      role: 'img',
      'aria-label': '体重趋势图：暂无体重记录'
    });
    emptySvg.style.display = 'block';

    // Decorative subtle gridlines
    [34, 72, 110, 144].forEach((y) => {
      emptySvg.appendChild(
        createSvgEl('line', {
          x1: 24,
          y1: y,
          x2: width - 24,
          y2: y,
          stroke: 'var(--border-strong, rgba(15, 23, 42, 0.14))',
          'stroke-width': '1',
          'stroke-dasharray': y === 144 ? null : '3 4'
        })
      );
    });

    // Subtle placeholder curve
    emptySvg.appendChild(
      createSvgEl('path', {
        d: 'M 36 112 C 110 104, 165 82, 235 88 S 300 68, 328 62',
        fill: 'none',
        stroke: 'var(--info, #3b82f6)',
        'stroke-width': '2',
        'stroke-dasharray': '5 5',
        'stroke-opacity': '0.32'
      })
    );

    emptySvg.appendChild(
      createSvgEl(
        'text',
        {
          x: width / 2,
          y: 78,
          'text-anchor': 'middle',
          fill: 'var(--text-secondary, #475569)',
          'font-size': '14',
          'font-weight': '600',
          'font-family': FONT_STACK
        },
        '暂无体重记录'
      )
    );
    emptySvg.appendChild(
      createSvgEl(
        'text',
        {
          x: width / 2,
          y: 100,
          'text-anchor': 'middle',
          fill: 'var(--text-muted, #64748b)',
          'font-size': '11.5',
          'font-family': FONT_STACK
        },
        '记录第一条体重后，这里将展示每日数据与 7 日均线'
      )
    );

    containerEl.replaceChildren(emptySvg);
    return;
  }

  const padLeft = 44;
  const padRight = 16;
  const padTop = 30;
  const padBottom = 30;
  const plotWidth = width - padLeft - padRight;
  const plotHeight = height - padTop - padBottom;
  const baselineY = padTop + plotHeight;

  // Compute Y bounds including raw values, moving averages, and goal weight
  const allYValues = [];
  validPoints.forEach((p) => {
    allYValues.push(p.weightDisplay, p.avgDisplay);
  });
  if (goalDisplay !== null) {
    allYValues.push(goalDisplay);
  }
  const minRaw = Math.min(...allYValues);
  const maxRaw = Math.max(...allYValues);
  const yScale = computeNiceRange(minRaw, maxRaw, isLb);
  const yRange = Math.max(0.1, yScale.max - yScale.min);

  const valueToY = (val) => baselineY - ((val - yScale.min) / yRange) * plotHeight;

  // Compute X coordinates (calendar time scaled if dates span > 0, else evenly spaced)
  const timesValid = validPoints.every((p) => Number.isFinite(p.timeMs));
  const minTime = timesValid ? Math.min(...validPoints.map((p) => p.timeMs)) : 0;
  const maxTime = timesValid ? Math.max(...validPoints.map((p) => p.timeMs)) : 0;
  const useTimeScale = validPoints.length > 1 && timesValid && maxTime > minTime;

  const coords = validPoints.map((p, idx) => {
    let x;
    if (validPoints.length === 1) {
      x = padLeft + plotWidth / 2;
    } else if (useTimeScale) {
      x = padLeft + ((p.timeMs - minTime) / (maxTime - minTime)) * plotWidth;
    } else {
      x = padLeft + (idx / (validPoints.length - 1)) * plotWidth;
    }
    return {
      ...p,
      x,
      rawY: valueToY(p.weightDisplay),
      avgY: valueToY(p.avgDisplay)
    };
  });

  const wrapper = document.createElement('div');
  wrapper.style.position = 'relative';
  wrapper.style.width = '100%';

  const areaGradId = nextUid('weight-area-grad');
  const latest = coords[coords.length - 1];
  const ariaLabel = `体重趋势图：共 ${coords.length} 条记录，最新体重 ${fmtWeight(latest.weightDisplay)} ${unitLabel}，7日均线 ${fmtWeight(latest.avgDisplay)} ${unitLabel}${goalDisplay !== null ? `，目标体重 ${fmtWeight(goalDisplay)} ${unitLabel}` : ''}`;

  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    width: '100%',
    role: 'img',
    'aria-label': ariaLabel
  });
  svg.style.display = 'block';
  svg.style.userSelect = 'none';
  svg.style.webkitUserSelect = 'none';
  svg.style.overflow = 'visible';

  // Gradient fill definition
  const defs = createSvgEl('defs');
  const grad = createSvgEl('linearGradient', {
    id: areaGradId,
    x1: '0%',
    y1: '0%',
    x2: '0%',
    y2: '100%'
  });
  grad.appendChild(createSvgEl('stop', { offset: '0%', 'stop-color': '#3b82f6', 'stop-opacity': '0.24' }));
  grad.appendChild(createSvgEl('stop', { offset: '85%', 'stop-color': '#3b82f6', 'stop-opacity': '0.03' }));
  grad.appendChild(createSvgEl('stop', { offset: '100%', 'stop-color': '#3b82f6', 'stop-opacity': '0' }));
  defs.appendChild(grad);
  svg.appendChild(defs);

  // Compact top legend + unit indicator
  const legendY = 12;
  svg.appendChild(
    createSvgEl(
      'text',
      {
        x: padLeft - 6,
        y: legendY + 3,
        'text-anchor': 'end',
        fill: 'var(--text-muted, #64748b)',
        'font-size': '10',
        'font-weight': '600',
        'font-family': FONT_STACK
      },
      unitLabel
    )
  );

  const legend = createSvgEl('g', { 'font-family': FONT_STACK, 'font-size': '10' });
  let lx = padLeft + 6;
  // 7日均线 legend
  legend.appendChild(
    createSvgEl('line', {
      x1: lx,
      y1: legendY,
      x2: lx + 14,
      y2: legendY,
      stroke: 'var(--info, #3b82f6)',
      'stroke-width': '2.4',
      'stroke-linecap': 'round'
    })
  );
  legend.appendChild(
    createSvgEl('text', { x: lx + 18, y: legendY + 3.5, fill: 'var(--text-muted, #64748b)' }, '7日均线')
  );
  lx += 68;
  // 每日记录 legend
  legend.appendChild(
    createSvgEl('circle', {
      cx: lx + 4,
      cy: legendY,
      r: '3',
      fill: 'var(--bg-card, #ffffff)',
      stroke: 'var(--info, #3b82f6)',
      'stroke-width': '1.8'
    })
  );
  legend.appendChild(
    createSvgEl('text', { x: lx + 12, y: legendY + 3.5, fill: 'var(--text-muted, #64748b)' }, '每日记录')
  );
  if (goalDisplay !== null) {
    lx += 64;
    legend.appendChild(
      createSvgEl('line', {
        x1: lx,
        y1: legendY,
        x2: lx + 14,
        y2: legendY,
        stroke: 'var(--accent, #10b981)',
        'stroke-width': '1.6',
        'stroke-dasharray': '4 3'
      })
    );
    legend.appendChild(
      createSvgEl(
        'text',
        { x: lx + 18, y: legendY + 3.5, fill: 'var(--accent, #10b981)', 'font-weight': '600' },
        `目标 ${fmtWeight(goalDisplay)}`
      )
    );
  }
  svg.appendChild(legend);

  // Horizontal gridlines & Y-axis labels
  yScale.ticks.forEach((tickVal, idx) => {
    const y = valueToY(tickVal);
    svg.appendChild(
      createSvgEl('line', {
        x1: padLeft,
        y1: y.toFixed(2),
        x2: width - padRight,
        y2: y.toFixed(2),
        stroke: idx === 0
          ? 'var(--border-strong, rgba(15, 23, 42, 0.14))'
          : 'var(--border, rgba(15, 23, 42, 0.08))',
        'stroke-width': idx === 0 ? '1.1' : '1'
      })
    );
    const yLabel = createSvgEl(
      'text',
      {
        x: padLeft - 6,
        y: (y + 3.5).toFixed(2),
        'text-anchor': 'end',
        fill: 'var(--text-muted, #64748b)',
        'font-size': '10',
        'font-family': FONT_STACK
      },
      tickVal.toFixed(1)
    );
    yLabel.style.fontVariantNumeric = 'tabular-nums';
    svg.appendChild(yLabel);
  });

  // Goal weight dashed line
  if (goalDisplay !== null) {
    const gy = valueToY(goalDisplay);
    svg.appendChild(
      createSvgEl('line', {
        x1: padLeft,
        y1: gy.toFixed(2),
        x2: width - padRight,
        y2: gy.toFixed(2),
        stroke: 'var(--accent, #10b981)',
        'stroke-width': '1.5',
        'stroke-dasharray': '5 4',
        'stroke-opacity': '0.9'
      })
    );
  }

  // Moving average area + smooth curve (for 2+ points)
  if (coords.length >= 2) {
    const avgPts = coords.map((c) => ({ x: c.x, y: c.avgY }));
    const curvePath = buildMonotonePath(avgPts);
    const areaPath = [
      curvePath,
      `L ${avgPts[avgPts.length - 1].x.toFixed(2)} ${baselineY.toFixed(2)}`,
      `L ${avgPts[0].x.toFixed(2)} ${baselineY.toFixed(2)}`,
      'Z'
    ].join(' ');

    svg.appendChild(
      createSvgEl('path', {
        d: areaPath,
        fill: `url(#${areaGradId})`,
        'pointer-events': 'none'
      })
    );

    svg.appendChild(
      createSvgEl('path', {
        d: curvePath,
        fill: 'none',
        stroke: 'var(--info, #3b82f6)',
        'stroke-width': '2.6',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'pointer-events': 'none'
      })
    );
  } else {
    // 1-point subtle spotlight halo + direct value tag
    const solo = coords[0];
    svg.appendChild(
      createSvgEl('circle', {
        cx: solo.x.toFixed(2),
        cy: solo.rawY.toFixed(2),
        r: '14',
        fill: 'var(--info, #3b82f6)',
        opacity: '0.12',
        'pointer-events': 'none'
      })
    );
    const soloText = createSvgEl(
      'text',
      {
        x: solo.x.toFixed(2),
        y: Math.max(padTop + 8, solo.rawY - 14).toFixed(2),
        'text-anchor': 'middle',
        fill: 'var(--text-primary, #0f172a)',
        'font-size': '12',
        'font-weight': '700',
        'font-family': FONT_STACK
      },
      `${fmtWeight(solo.weightDisplay)} ${unitLabel}`
    );
    soloText.style.fontVariantNumeric = 'tabular-nums';
    svg.appendChild(soloText);
  }

  // Interactive selection crosshair + active point halo (hidden until a point is tapped)
  const crosshairLine = createSvgEl('line', {
    x1: 0,
    y1: padTop,
    x2: 0,
    y2: baselineY,
    stroke: 'var(--info, #3b82f6)',
    'stroke-width': '1.2',
    'stroke-dasharray': '3 3',
    'stroke-opacity': '0.55',
    visibility: 'hidden',
    'pointer-events': 'none'
  });
  const activeHalo = createSvgEl('circle', {
    cx: 0,
    cy: 0,
    r: '8',
    fill: 'var(--info, #3b82f6)',
    'fill-opacity': '0.22',
    visibility: 'hidden',
    'pointer-events': 'none'
  });
  svg.appendChild(crosshairLine);
  svg.appendChild(activeHalo);

  // Floating HTML tooltip overlay (clamped cleanly inside wrapper bounds)
  const tooltipEl = document.createElement('div');
  tooltipEl.setAttribute('role', 'status');
  tooltipEl.style.position = 'absolute';
  tooltipEl.style.pointerEvents = 'none';
  tooltipEl.style.zIndex = '4';
  tooltipEl.style.display = 'none';
  tooltipEl.style.padding = '7px 10px';
  tooltipEl.style.borderRadius = '10px';
  tooltipEl.style.background = 'var(--bg-card, #ffffff)';
  tooltipEl.style.border = '1px solid var(--border-strong, rgba(15, 23, 42, 0.16))';
  tooltipEl.style.boxShadow = 'var(--shadow-md, 0 8px 24px rgba(15, 23, 42, 0.14))';
  tooltipEl.style.color = 'var(--text-primary, #0f172a)';
  tooltipEl.style.fontSize = '11.5px';
  tooltipEl.style.lineHeight = '1.45';
  tooltipEl.style.fontFamily = FONT_STACK;
  tooltipEl.style.fontVariantNumeric = 'tabular-nums';
  tooltipEl.style.maxWidth = '195px';
  tooltipEl.style.whiteSpace = 'nowrap';

  let activeIdx = -1;

  const hideTooltip = () => {
    activeIdx = -1;
    crosshairLine.setAttribute('visibility', 'hidden');
    activeHalo.setAttribute('visibility', 'hidden');
    tooltipEl.style.display = 'none';
  };

  const showPointTooltip = (pt, idx, notifyCallback = true) => {
    activeIdx = idx;
    crosshairLine.setAttribute('x1', pt.x.toFixed(2));
    crosshairLine.setAttribute('x2', pt.x.toFixed(2));
    crosshairLine.setAttribute('visibility', 'visible');
    activeHalo.setAttribute('cx', pt.x.toFixed(2));
    activeHalo.setAttribute('cy', pt.rawY.toFixed(2));
    activeHalo.setAttribute('visibility', 'visible');

    // Build tooltip contents safely via DOM nodes
    tooltipEl.replaceChildren();
    const dateLine = document.createElement('div');
    dateLine.style.fontWeight = '700';
    dateLine.style.marginBottom = '2px';
    dateLine.textContent = pt.date || '未知日期';
    tooltipEl.appendChild(dateLine);

    const valLine = document.createElement('div');
    valLine.textContent = `当日：${fmtWeight(pt.weightDisplay)} ${unitLabel} · 均线：${fmtWeight(pt.avgDisplay)}`;
    tooltipEl.appendChild(valLine);

    if (pt.note) {
      const noteLine = document.createElement('div');
      noteLine.style.color = 'var(--text-muted, #64748b)';
      noteLine.style.fontSize = '10.5px';
      noteLine.style.marginTop = '2px';
      noteLine.style.overflow = 'hidden';
      noteLine.style.textOverflow = 'ellipsis';
      noteLine.textContent = `备注：${pt.note}`;
      tooltipEl.appendChild(noteLine);
    }

    const leftPct = (pt.x / width) * 100;
    const topPct = (pt.rawY / height) * 100;
    tooltipEl.style.display = 'block';
    tooltipEl.style.left = `${Math.min(82, Math.max(18, leftPct)).toFixed(1)}%`;
    tooltipEl.style.transform = leftPct > 68
      ? 'translate(-85%, -115%)'
      : leftPct < 32
        ? 'translate(-15%, -115%)'
        : 'translate(-50%, -115%)';
    if (topPct < 36) {
      tooltipEl.style.top = `${Math.min(72, topPct + 8).toFixed(1)}%`;
      tooltipEl.style.transform = tooltipEl.style.transform.replace('-115%', '12%');
    } else {
      tooltipEl.style.top = `${topPct.toFixed(1)}%`;
    }

    if (notifyCallback && typeof onSelectPoint === 'function') {
      onSelectPoint(pt.raw);
    }
  };

  // Click on blank SVG dismisses tooltip
  svg.addEventListener('click', (e) => {
    if (e.target === svg) {
      hideTooltip();
    }
  });

  // Raw daily weigh-in dots & generous tap targets
  const dotsLayer = createSvgEl('g');
  const dotRadius = coords.length > 35 ? 2.6 : coords.length > 18 ? 3.2 : 4;

  coords.forEach((pt, idx) => {
    const pointGroup = createSvgEl('g', {
      role: 'button',
      tabindex: '0',
      'aria-label': `${pt.date}，体重 ${fmtWeight(pt.weightDisplay)} ${unitLabel}，7日均线 ${fmtWeight(pt.avgDisplay)} ${unitLabel}${pt.note ? `，备注 ${pt.note}` : ''}`
    });
    pointGroup.style.cursor = 'pointer';

    pointGroup.appendChild(
      createSvgEl('circle', {
        cx: pt.x.toFixed(2),
        cy: pt.rawY.toFixed(2),
        r: dotRadius,
        fill: 'var(--bg-card, #ffffff)',
        stroke: 'var(--info, #3b82f6)',
        'stroke-width': coords.length > 35 ? '1.6' : '2'
      })
    );

    // Touch-friendly invisible hit target
    pointGroup.appendChild(
      createSvgEl('circle', {
        cx: pt.x.toFixed(2),
        cy: pt.rawY.toFixed(2),
        r: '15',
        fill: 'transparent'
      })
    );

    const handleSelect = (e) => {
      e.stopPropagation();
      if (activeIdx === idx) {
        hideTooltip();
        return;
      }
      showPointTooltip(pt, idx, true);
    };

    pointGroup.addEventListener('click', handleSelect);
    pointGroup.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleSelect(e);
      }
    });

    dotsLayer.appendChild(pointGroup);
  });
  svg.appendChild(dotsLayer);

  // X-axis date labels (pick up to 5 non-overlapping points)
  const xLabelIndices = new Set();
  if (coords.length <= 5) {
    coords.forEach((_, i) => xLabelIndices.add(i));
  } else {
    const labelCount = 5;
    for (let i = 0; i < labelCount; i += 1) {
      xLabelIndices.add(Math.round((i * (coords.length - 1)) / (labelCount - 1)));
    }
  }

  const minLabelGap = 52;
  const lastPt = coords[coords.length - 1];
  let lastLabelX = -Infinity;
  Array.from(xLabelIndices)
    .sort((a, b) => a - b)
    .forEach((idx, pos, arr) => {
      const pt = coords[idx];
      const isFinal = pos === arr.length - 1;
      if (!isFinal && (pt.x - lastLabelX < minLabelGap || lastPt.x - pt.x < minLabelGap)) {
        return;
      }
      lastLabelX = pt.x;
      const anchor = coords.length === 1
        ? 'middle'
        : idx === 0
          ? 'start'
          : idx === coords.length - 1
            ? 'end'
            : 'middle';
      const label = createSvgEl(
        'text',
        {
          x: pt.x.toFixed(2),
          y: (baselineY + 18).toFixed(2),
          'text-anchor': anchor,
          fill: 'var(--text-muted, #64748b)',
          'font-size': '10',
          'font-family': FONT_STACK
        },
        formatShortDate(pt.date)
      );
      label.style.fontVariantNumeric = 'tabular-nums';
      svg.appendChild(label);
    });

  wrapper.appendChild(svg);
  wrapper.appendChild(tooltipEl);
  containerEl.replaceChildren(wrapper);
}
