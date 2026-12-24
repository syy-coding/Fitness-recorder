import {
  getWeights,
  addOrUpdateWeight,
  deleteWeight,
  saveProfile,
  setDailyTarget,
} from '../storage.js';
import {
  formatDateLocal,
  shiftDate,
  calculateCalorieTarget,
  computeMacroTargets,
  computeWeightMovingAverage,
  evaluateWeightGoalAdjustment,
  kgToLb,
  lbToKg,
} from '../calculator.js';
import { renderWeightTrendChart } from '../charts.js';

const weightState = {
  rangeDays: 30, // 7 | 30 | 90 | 0 (all)
  selectedPoint: null,
  adjustmentBanner: null, // { evalResult, applied, previousTarget, newWeightKg }
  showAllHistory: false,
};

function findMatchingMacroPresetId(macroSplit, presets) {
  if (!macroSplit) return 'balanced';
  const found = presets.find(
    (p) =>
      p.split.proteinPct === macroSplit.proteinPct &&
      p.split.carbsPct === macroSplit.carbsPct &&
      p.split.fatPct === macroSplit.fatPct
  );
  return found ? found.id : 'balanced';
}

export async function renderWeightView(container, ctx) {
  const {
    escapeHtml,
    profile,
    formatWeight,
    formatWeightDelta,
    formatDateCN,
    ACTIVITY_OPTIONS,
    GOAL_MODES,
    MACRO_PRESETS,
  } = ctx;

  const isLb = profile.unit === 'lb';
  const unitLabel = isLb ? 'lb' : 'kg';
  const todayStr = formatDateLocal();

  const allWeights = await getWeights();
  const fullSeries = computeWeightMovingAverage(allWeights, 7);

  // Filter series according to selected time range
  let filteredSeries = fullSeries;
  if (weightState.rangeDays > 0 && fullSeries.length > 0) {
    const cutoff = shiftDate(todayStr, -(weightState.rangeDays - 1));
    const subset = fullSeries.filter((pt) => pt.date >= cutoff);
    filteredSeries = subset.length > 0 ? subset : fullSeries.slice(-1);
  }

  const latestPoint = fullSeries.length > 0 ? fullSeries[fullSeries.length - 1] : null;
  const currentKg = latestPoint ? latestPoint.weightKg : Number(profile.currentWeightKg || 70);
  const currentAvgKg = latestPoint ? latestPoint.movingAvg : currentKg;
  const goalKg = Number(profile.goalWeightKg || 65);
  const diffToGoalKg = currentKg - goalKg;

  const rangeStartPoint = filteredSeries.length > 0 ? filteredSeries[0] : null;
  const rangeEndPoint = filteredSeries.length > 0 ? filteredSeries[filteredSeries.length - 1] : null;
  const rangeDeltaKg =
    rangeStartPoint && rangeEndPoint && filteredSeries.length >= 2
      ? rangeEndPoint.weightKg - rangeStartPoint.weightKg
      : null;

  const defaultWeightInputVal = isLb ? kgToLb(currentKg).toFixed(1) : currentKg.toFixed(1);

  // Prepare chronological delta map for history list
  const deltaById = new Map();
  for (let i = 0; i < allWeights.length; i++) {
    const cur = allWeights[i];
    const prev = i > 0 ? allWeights[i - 1] : null;
    deltaById.set(cur.id, prev ? cur.weightKg - prev.weightKg : null);
  }
  const reverseHistory = [...allWeights].reverse();
  const visibleHistory = weightState.showAllHistory ? reverseHistory : reverseHistory.slice(0, 15);

  // Prepare form draft values
  const draftProfile = {
    gender: profile.gender || 'male',
    age: profile.age || 28,
    heightCm: profile.heightCm || 172,
    currentWeightKg: currentKg,
    goalWeightKg: goalKg,
    activityLevel: profile.activityLevel || 'moderate',
    goalMode: profile.goalMode || 'lose',
    weeklyRateKg: Number(profile.weeklyRateKg ?? 0.5),
    autoAdjustCalories: profile.autoAdjustCalories !== false,
    manualTargetOverride: profile.manualTargetOverride > 0 ? Math.round(profile.manualTargetOverride) : null,
    macroSplit: profile.macroSplit || { proteinPct: 30, carbsPct: 40, fatPct: 30 },
  };
  const activeMacroPresetId = findMatchingMacroPresetId(draftProfile.macroSplit, MACRO_PRESETS);

  const banner = weightState.adjustmentBanner;

  container.innerHTML = `
    <div class="view-stack">
      <!-- Smart Adaptive Calorie Adjustment Banner -->
      ${
        banner
          ? `<section class="card adjustment-banner ${banner.applied ? 'adjustment-applied' : 'adjustment-suggested'}" id="weight-adjustment-banner">
               <div class="row-between">
                 <h2 class="adjustment-title">
                   ${banner.applied ? '🎯 每日热量目标已自动校准' : '💡 体重变化 · 建议校准每日热量目标'}
                 </h2>
                 <button type="button" class="icon-delete-btn" id="btn-dismiss-banner" aria-label="关闭提示">✕</button>
               </div>

               <div class="adjustment-compare tabular-nums">
                 <span class="adj-old">${Math.round(banner.previousTarget)} kcal</span>
                 <span class="adj-arrow">→</span>
                 <strong class="adj-new">${Math.round(banner.evalResult.recommendedTarget)} kcal</strong>
                 <span class="badge ${banner.evalResult.delta > 0 ? 'badge-success' : 'badge-warn'}">
                   ${banner.evalResult.delta > 0 ? '+' : ''}${Math.round(banner.evalResult.delta)} kcal/天
                 </span>
               </div>

               <p class="adjustment-reason">${escapeHtml(banner.evalResult.reason)}</p>

               ${
                 banner.evalResult.actualWeeklyRateKg !== null && banner.evalResult.actualWeeklyRateKg !== undefined
                   ? `<div class="adjustment-rate-pill tabular-nums">
                        实测周变化：${banner.evalResult.actualWeeklyRateKg > 0 ? '+' : ''}${Number(banner.evalResult.actualWeeklyRateKg).toFixed(2)} kg/周
                        · 预期：${banner.evalResult.expectedWeeklyRateKg > 0 ? '+' : ''}${Number(banner.evalResult.expectedWeeklyRateKg).toFixed(2)} kg/周
                        ${banner.evalResult.adaptiveNudge ? ` · 趋势微调 ${banner.evalResult.adaptiveNudge > 0 ? '+' : ''}${banner.evalResult.adaptiveNudge} kcal` : ''}
                      </div>`
                   : ''
               }

               <div class="adjustment-actions">
                 ${
                   banner.applied
                     ? `<button type="button" class="btn btn-primary btn-sm" id="btn-accept-banner">知道了</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-undo-adjustment">↩️ 撤销校准（恢复 ${Math.round(banner.previousTarget)} kcal）</button>`
                     : `<button type="button" class="btn btn-primary btn-sm" id="btn-apply-adjustment">✅ 立即应用新目标 (${Math.round(banner.evalResult.recommendedTarget)} kcal)</button>
                        <button type="button" class="btn btn-secondary btn-sm" id="btn-dismiss-banner-2">保持原目标</button>`
                 }
               </div>
             </section>`
          : ''
      }

      <!-- Quick Weight Log Card -->
      <section class="card weight-log-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">记录今日体重</h2>
            <span class="card-sub-hint">记录后自动评估 BMR/TDEE 与近期减重速率</span>
          </div>
          <span class="badge badge-success tabular-nums">当前目标 ${Math.round(profile.dailyCalorieTarget || 0)} kcal</span>
        </div>

        <form id="weight-log-form" class="stack-sm">
          <div class="grid-2">
            <div class="form-group">
              <label class="form-label" for="wl-value">体重（${unitLabel}）</label>
              <input id="wl-value" class="input input-lg tabular-nums" type="number" inputmode="decimal" min="25" max="500" step="0.1" value="${defaultWeightInputVal}" required>
            </div>
            <div class="form-group">
              <label class="form-label" for="wl-date">测量日期</label>
              <input id="wl-date" class="input" type="date" value="${todayStr}" required>
            </div>
          </div>

          <div class="weight-log-bottom-row">
            <input id="wl-note" class="input" type="text" placeholder="备注（如：晨起空腹、运动后）">
            <button type="submit" class="btn btn-primary weight-submit-btn">记录体重</button>
          </div>
        </form>
      </section>

      <!-- Interactive Weight Trend Card -->
      <section class="card weight-trend-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">体重变化趋势</h2>
            <span class="card-sub-hint">平滑曲线为 7 日移动均线，过滤单日水分波动</span>
          </div>
        </div>

        <div class="range-chips-row" id="weight-range-chips">
          ${[
            { days: 7, label: '7天' },
            { days: 30, label: '30天' },
            { days: 90, label: '90天' },
            { days: 0, label: '全部' },
          ]
            .map(
              (r) => `<button type="button" class="chip ${weightState.rangeDays === r.days ? 'active' : ''}" data-days="${r.days}">${r.label}</button>`
            )
            .join('')}
        </div>

        <div class="grid-2 weight-stats-grid">
          <div class="stat-tile">
            <span class="stat-label">最新体重</span>
            <strong class="stat-val tabular-nums">${formatWeight(currentKg, profile.unit)}</strong>
          </div>
          <div class="stat-tile">
            <span class="stat-label">7日移动均线</span>
            <strong class="stat-val tabular-nums">${formatWeight(currentAvgKg, profile.unit)}</strong>
          </div>
          <div class="stat-tile">
            <span class="stat-label">距目标体重 (${formatWeight(goalKg, profile.unit)})</span>
            <strong class="stat-val tabular-nums ${Math.abs(diffToGoalKg) <= 0.3 ? 'text-accent' : ''}">
              ${Math.abs(diffToGoalKg) <= 0.2 ? '已达成 🎉' : formatWeightDelta(diffToGoalKg, profile.unit)}
            </strong>
          </div>
          <div class="stat-tile">
            <span class="stat-label">所选区间变化</span>
            <strong class="stat-val tabular-nums ${rangeDeltaKg !== null && rangeDeltaKg < 0 ? 'text-accent' : ''}">
              ${rangeDeltaKg === null ? '需 ≥2 次记录' : formatWeightDelta(rangeDeltaKg, profile.unit)}
            </strong>
          </div>
        </div>

        <div class="weight-chart-host" id="weight-trend-chart"></div>
        <div class="selected-point-bar hidden" id="weight-point-detail"></div>
      </section>

      <!-- Body Profile & Calorie Target Engine Card -->
      <section class="card profile-engine-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">身体档案与热量目标引擎</h2>
            <span class="card-sub-hint">实时试算 BMR / TDEE 与宏量营养分配</span>
          </div>
        </div>

        <form id="profile-engine-form" class="stack-md">
          <div class="form-group">
            <label class="form-label">性别</label>
            <div class="segmented-row" data-draft-field="gender">
              <button type="button" class="chip ${draftProfile.gender === 'male' ? 'active' : ''}" data-val="male">男</button>
              <button type="button" class="chip ${draftProfile.gender === 'female' ? 'active' : ''}" data-val="female">女</button>
            </div>
          </div>

          <div class="grid-3">
            <div class="form-group">
              <label class="form-label" for="pe-age">年龄</label>
              <input id="pe-age" class="input tabular-nums" type="number" inputmode="numeric" min="14" max="95" value="${draftProfile.age}">
            </div>
            <div class="form-group">
              <label class="form-label" for="pe-height">身高 (cm)</label>
              <input id="pe-height" class="input tabular-nums" type="number" inputmode="decimal" min="120" max="230" step="0.5" value="${draftProfile.heightCm}">
            </div>
            <div class="form-group">
              <label class="form-label" for="pe-goal-weight">目标 (${unitLabel})</label>
              <input id="pe-goal-weight" class="input tabular-nums" type="number" inputmode="decimal" min="25" max="500" step="0.1" value="${isLb ? kgToLb(goalKg).toFixed(1) : goalKg.toFixed(1)}">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="pe-activity">日常活动水平</label>
            <select id="pe-activity" class="select">
              ${ACTIVITY_OPTIONS.map(
                (opt) => `<option value="${opt.value}" ${draftProfile.activityLevel === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
              ).join('')}
            </select>
          </div>

          <div class="form-group">
            <label class="form-label">目标模式</label>
            <div class="segmented-row" data-draft-field="goalMode">
              ${GOAL_MODES.map(
                (m) => `<button type="button" class="chip ${draftProfile.goalMode === m.id ? 'active' : ''}" data-val="${m.id}">${escapeHtml(m.label)}</button>`
              ).join('')}
            </div>
          </div>

          <div class="form-group ${draftProfile.goalMode === 'maintain' ? 'hidden' : ''}" id="pe-rate-group">
            <label class="form-label">期望每周体重变化速率</label>
            <div class="segmented-row" data-draft-field="weeklyRateKg">
              ${[
                { val: 0.25, label: '0.25 kg/周 (温和)' },
                { val: 0.5, label: '0.5 kg/周 (推荐)' },
                { val: 0.75, label: '0.75 kg/周 (积极)' },
              ]
                .map(
                  (r) => `<button type="button" class="chip ${Math.abs(draftProfile.weeklyRateKg - r.val) < 0.05 ? 'active' : ''}" data-val="${r.val}">${r.label}</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">三大营养素比例预设</label>
            <div class="macro-preset-grid" id="pe-macro-presets">
              ${MACRO_PRESETS.map(
                (mp) => `
                  <button type="button" class="macro-preset-card ${activeMacroPresetId === mp.id ? 'active' : ''}" data-macro-id="${mp.id}">
                    <strong>${escapeHtml(mp.label)}</strong>
                    <span>${escapeHtml(mp.desc)}</span>
                  </button>
                `
              ).join('')}
            </div>
          </div>

          <label class="switch-row">
            <div>
              <strong>记录体重时自动同步更新每日热量目标</strong>
              <p class="text-muted">关闭后将仅显示建议卡片，由你手动决定是否应用</p>
            </div>
            <input type="checkbox" id="pe-auto-adjust" class="toggle-checkbox" ${draftProfile.autoAdjustCalories ? 'checked' : ''}>
          </label>

          <div class="form-group">
            <label class="form-label" for="pe-manual-override">手动固定每日目标（可选 · 留空使用公式自动计算）</label>
            <input id="pe-manual-override" class="input tabular-nums" type="number" inputmode="numeric" min="1000" max="6000" step="10" placeholder="留空表示由科学公式动态计算" value="${draftProfile.manualTargetOverride || ''}">
          </div>

          <!-- Live Calculation Preview -->
          <div class="formula-preview-box" id="pe-live-preview"></div>

          <button type="submit" class="btn btn-primary btn-block">保存档案并更新今日热量目标</button>
        </form>
      </section>

      <!-- Weight History Card -->
      <section class="card weight-history-card">
        <div class="card-header">
          <div>
            <h2 class="card-title">历史体重记录 (${allWeights.length})</h2>
            <span class="card-sub-hint">按时间倒序展示，可随时回溯目标变化</span>
          </div>
        </div>

        ${
          allWeights.length === 0
            ? `<div class="empty-state compact-empty">
                 <p>还没有体重记录</p>
                 <p class="text-muted">在上方输入今天体重即可开始追踪曲线</p>
               </div>`
            : `<ul class="weight-history-list">
                 ${visibleHistory
                   .map((entry) => {
                     const delta = deltaById.get(entry.id);
                     const deltaClass =
                       delta === null || Math.abs(delta) < 0.05
                         ? 'delta-flat'
                         : delta < 0
                           ? 'delta-down'
                           : 'delta-up';
                     return `
                       <li class="weight-history-row">
                         <div class="wh-main">
                           <div class="wh-top">
                             <strong class="wh-weight tabular-nums">${formatWeight(entry.weightKg, profile.unit)}</strong>
                             ${
                               delta !== null
                                 ? `<span class="wh-delta tabular-nums ${deltaClass}">${formatWeightDelta(delta, profile.unit)}</span>`
                                 : '<span class="wh-delta delta-flat">首次</span>'
                             }
                             ${
                               entry.targetAtLog
                                 ? `<span class="mini-tag tabular-nums">目标 ${Math.round(entry.targetAtLog)} kcal</span>`
                                 : ''
                             }
                           </div>
                           <div class="wh-sub">
                             <span>${escapeHtml(formatDateCN(entry.date))}</span>
                             ${entry.note ? `<span>· ${escapeHtml(entry.note)}</span>` : ''}
                           </div>
                         </div>
                         <button type="button" class="icon-delete-btn" data-del-weight="${escapeHtml(entry.id)}" aria-label="删除体重记录">✕</button>
                       </li>
                     `;
                   })
                   .join('')}
               </ul>
               ${
                 reverseHistory.length > 15
                   ? `<button type="button" class="btn btn-ghost btn-block btn-sm" id="btn-toggle-history">
                        ${weightState.showAllHistory ? '收起历史记录' : `展开全部 ${reverseHistory.length} 条记录`}
                      </button>`
                   : ''
               }`
        }
      </section>
    </div>
  `;

  // Render Weight Trend SVG Chart
  const chartHost = container.querySelector('#weight-trend-chart');
  const detailBar = container.querySelector('#weight-point-detail');
  if (chartHost) {
    renderWeightTrendChart(chartHost, {
      series: filteredSeries,
      goalWeightKg: goalKg,
      unit: profile.unit || 'kg',
      onSelectPoint: (pt) => {
        if (!pt || !detailBar) return;
        detailBar.classList.remove('hidden');
        detailBar.innerHTML = `
          <span class="tabular-nums"><strong>${escapeHtml(formatDateCN(pt.date))}</strong> · 实测 ${formatWeight(pt.weightKg, profile.unit)} · 7日均线 ${formatWeight(pt.movingAvg, profile.unit)}</span>
          ${pt.note ? `<span class="text-muted">备注：${escapeHtml(pt.note)}</span>` : ''}
        `;
      },
    });
  }

  // Banner Action Handlers
  const dismissBanner = () => {
    weightState.adjustmentBanner = null;
    renderWeightView(container, ctx);
  };
  container.querySelector('#btn-dismiss-banner')?.addEventListener('click', dismissBanner);
  container.querySelector('#btn-dismiss-banner-2')?.addEventListener('click', dismissBanner);
  container.querySelector('#btn-accept-banner')?.addEventListener('click', dismissBanner);

  container.querySelector('#btn-apply-adjustment')?.addEventListener('click', async () => {
    if (!weightState.adjustmentBanner) return;
    const recTarget = Math.round(weightState.adjustmentBanner.evalResult.recommendedTarget);
    const updated = await saveProfile({
      dailyCalorieTarget: recTarget,
      manualTargetOverride: null,
    });
    const macros = computeMacroTargets(recTarget, updated.macroSplit);
    await setDailyTarget(todayStr, {
      date: todayStr,
      targetCalories: recTarget,
      proteinG: macros.proteinG,
      carbsG: macros.carbsG,
      fatG: macros.fatG,
      weightKg: updated.currentWeightKg,
      reason: weightState.adjustmentBanner.evalResult.reason,
    });
    ctx.setProfile(updated);
    weightState.adjustmentBanner = null;
    ctx.toast(`每日热量目标已更新为 ${recTarget} kcal`, 'success');
    await renderWeightView(container, ctx);
  });

  container.querySelector('#btn-undo-adjustment')?.addEventListener('click', async () => {
    if (!weightState.adjustmentBanner) return;
    const prevTarget = Math.round(weightState.adjustmentBanner.previousTarget);
    const updated = await saveProfile({ dailyCalorieTarget: prevTarget });
    const macros = computeMacroTargets(prevTarget, updated.macroSplit);
    await setDailyTarget(todayStr, {
      date: todayStr,
      targetCalories: prevTarget,
      proteinG: macros.proteinG,
      carbsG: macros.carbsG,
      fatG: macros.fatG,
      weightKg: updated.currentWeightKg,
      reason: '用户撤销自动校准',
    });
    ctx.setProfile(updated);
    weightState.adjustmentBanner = null;
    ctx.toast(`已撤销自动校准，恢复原目标 ${prevTarget} kcal`, 'info');
    await renderWeightView(container, ctx);
  });

  // Quick Weight Log Form Submit
  container.querySelector('#weight-log-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawVal = Number(container.querySelector('#wl-value').value);
    const date = container.querySelector('#wl-date').value || todayStr;
    const note = (container.querySelector('#wl-note').value || '').trim();
    const weightKg = Number((isLb ? lbToKg(rawVal) : rawVal).toFixed(1));

    if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 300) {
      ctx.toast('请输入合理的体重范围（25-300 kg）', 'warn');
      return;
    }

    const prevTarget = Number(profile.dailyCalorieTarget) || calculateCalorieTarget(profile).targetCalories;
    await addOrUpdateWeight({
      date,
      weightKg,
      note,
      targetAtLog: prevTarget,
    });

    const updatedWeights = await getWeights();
    const newestEntry = updatedWeights[updatedWeights.length - 1];
    const newestWeightKg = newestEntry ? newestEntry.weightKg : weightKg;

    const evalResult = evaluateWeightGoalAdjustment(profile, updatedWeights, newestWeightKg);
    const targetChanged = Math.round(evalResult.recommendedTarget) !== Math.round(prevTarget);

    if (profile.autoAdjustCalories && !profile.manualTargetOverride && evalResult.shouldSuggest && targetChanged) {
      const newTarget = Math.round(evalResult.recommendedTarget);
      const updatedProfile = await saveProfile({
        currentWeightKg: newestWeightKg,
        dailyCalorieTarget: newTarget,
      });
      const macros = computeMacroTargets(newTarget, updatedProfile.macroSplit);
      await setDailyTarget(todayStr, {
        date: todayStr,
        targetCalories: newTarget,
        proteinG: macros.proteinG,
        carbsG: macros.carbsG,
        fatG: macros.fatG,
        weightKg: newestWeightKg,
        reason: evalResult.reason,
      });
      ctx.setProfile(updatedProfile);
      weightState.adjustmentBanner = {
        evalResult,
        applied: true,
        previousTarget: prevTarget,
        newWeightKg: newestWeightKg,
      };
      ctx.toast(`已记录体重 ${formatWeight(weightKg, profile.unit)}，每日目标已同步更新`, 'success');
    } else if (evalResult.shouldSuggest && targetChanged) {
      const updatedProfile = await saveProfile({ currentWeightKg: newestWeightKg });
      ctx.setProfile(updatedProfile);
      weightState.adjustmentBanner = {
        evalResult,
        applied: false,
        previousTarget: prevTarget,
        newWeightKg: newestWeightKg,
      };
      ctx.toast('体重已记录，请查看顶部热量目标校准建议', 'info');
    } else {
      const updatedProfile = await saveProfile({ currentWeightKg: newestWeightKg });
      ctx.setProfile(updatedProfile);
      weightState.adjustmentBanner = null;
      ctx.toast(`已记录体重 ${formatWeight(weightKg, profile.unit)}`, 'success');
    }

    await renderWeightView(container, ctx);
  });

  // Time Range Chips
  container.querySelector('#weight-range-chips')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-days]');
    if (!btn) return;
    weightState.rangeDays = Number(btn.dataset.days);
    renderWeightView(container, ctx);
  });

  // Profile Engine Live Preview & Interactions
  const previewEl = container.querySelector('#pe-live-preview');
  const rateGroupEl = container.querySelector('#pe-rate-group');
  const ageEl = container.querySelector('#pe-age');
  const heightEl = container.querySelector('#pe-height');
  const goalWeightEl = container.querySelector('#pe-goal-weight');
  const activityEl = container.querySelector('#pe-activity');
  const autoAdjustEl = container.querySelector('#pe-auto-adjust');
  const manualOverrideEl = container.querySelector('#pe-manual-override');

  const updateEnginePreview = () => {
    const age = Number(ageEl.value);
    const height = Number(heightEl.value);
    const gwRaw = Number(goalWeightEl.value);
    const manualRaw = Number(manualOverrideEl.value);

    if (Number.isFinite(age) && age >= 14 && age <= 95) draftProfile.age = Math.round(age);
    if (Number.isFinite(height) && height >= 120 && height <= 230) draftProfile.heightCm = height;
    if (Number.isFinite(gwRaw) && gwRaw > 20) draftProfile.goalWeightKg = Number((isLb ? lbToKg(gwRaw) : gwRaw).toFixed(1));
    draftProfile.activityLevel = activityEl.value;
    draftProfile.autoAdjustCalories = Boolean(autoAdjustEl.checked);
    draftProfile.manualTargetOverride = Number.isFinite(manualRaw) && manualRaw >= 1000 ? Math.round(manualRaw) : null;

    if (rateGroupEl) {
      rateGroupEl.classList.toggle('hidden', draftProfile.goalMode === 'maintain');
    }

    const res = calculateCalorieTarget(draftProfile);
    const hitFloor = !draftProfile.manualTargetOverride && res.targetCalories <= res.minSafeCalories && draftProfile.goalMode === 'lose';

    previewEl.innerHTML = `
      <div class="row-between">
        <span class="formula-preview-label">
          ${draftProfile.manualTargetOverride ? '手动固定每日目标' : '科学推荐每日目标'}
        </span>
        <strong class="formula-preview-kcal tabular-nums">${res.targetCalories} <small>kcal</small></strong>
      </div>
      <div class="formula-preview-meta tabular-nums">
        <span>基础代谢 BMR ${res.bmr}</span>
        <span>·</span>
        <span>日耗 TDEE ${res.tdee}</span>
        <span>·</span>
        <span>差值 ${res.deltaFromTdee > 0 ? '+' : ''}${res.deltaFromTdee}</span>
      </div>
      <div class="formula-preview-macros tabular-nums">
        <span><i class="macro-dot" style="background:var(--protein)"></i>蛋白 ${res.macros.proteinG}g</span>
        <span><i class="macro-dot" style="background:var(--carbs)"></i>碳水 ${res.macros.carbsG}g</span>
        <span><i class="macro-dot" style="background:var(--fat)"></i>脂肪 ${res.macros.fatG}g</span>
      </div>
      ${
        hitFloor
          ? `<p class="formula-floor-note">🛡️ 已自动保护最低安全热量下限（${res.minSafeCalories} kcal），避免过度节食损伤代谢。</p>`
          : ''
      }
    `;
    return res;
  };

  container.querySelectorAll('[data-draft-field]').forEach((group) => {
    const field = group.dataset.draftField;
    group.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-val]');
      if (!btn) return;
      draftProfile[field] = field === 'weeklyRateKg' ? Number(btn.dataset.val) : btn.dataset.val;
      group.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
      updateEnginePreview();
    });
  });

  container.querySelector('#pe-macro-presets')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-macro-id]');
    if (!btn) return;
    const preset = MACRO_PRESETS.find((m) => m.id === btn.dataset.macroId);
    if (!preset) return;
    draftProfile.macroSplit = { ...preset.split };
    container.querySelectorAll('#pe-macro-presets button').forEach((b) => b.classList.toggle('active', b === btn));
    updateEnginePreview();
  });

  [ageEl, heightEl, goalWeightEl, activityEl, autoAdjustEl, manualOverrideEl].forEach((el) => {
    el?.addEventListener('input', updateEnginePreview);
    el?.addEventListener('change', updateEnginePreview);
  });

  updateEnginePreview();

  container.querySelector('#profile-engine-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = updateEnginePreview();
    const saved = await saveProfile({
      gender: draftProfile.gender,
      age: draftProfile.age,
      heightCm: Number(draftProfile.heightCm.toFixed(1)),
      goalWeightKg: draftProfile.goalWeightKg,
      activityLevel: draftProfile.activityLevel,
      goalMode: draftProfile.goalMode,
      weeklyRateKg: draftProfile.goalMode === 'maintain' ? 0 : draftProfile.weeklyRateKg,
      macroSplit: draftProfile.macroSplit,
      autoAdjustCalories: draftProfile.autoAdjustCalories,
      manualTargetOverride: draftProfile.manualTargetOverride,
      dailyCalorieTarget: res.targetCalories,
    });

    await setDailyTarget(todayStr, {
      date: todayStr,
      targetCalories: res.targetCalories,
      proteinG: res.macros.proteinG,
      carbsG: res.macros.carbsG,
      fatG: res.macros.fatG,
      weightKg: saved.currentWeightKg,
      reason: '更新个人档案与目标方案',
    });

    ctx.setProfile(saved);
    weightState.adjustmentBanner = null;
    ctx.toast(`身体档案已保存，今日热量目标：${res.targetCalories} kcal`, 'success');
    await renderWeightView(container, ctx);
  });

  // History Delete & Expand Toggle
  const weightById = new Map(allWeights.map((w) => [w.id, w]));

  container.querySelectorAll('[data-del-weight]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const entry = weightById.get(btn.dataset.delWeight);
      if (!entry) return;
      const backup = { ...entry };
      await deleteWeight(entry.id);
      const remaining = await getWeights();
      if (remaining.length > 0) {
        const updated = await saveProfile({ currentWeightKg: remaining[remaining.length - 1].weightKg });
        ctx.setProfile(updated);
      }
      await renderWeightView(container, ctx);
      ctx.toast(`已删除 ${formatDateCN(entry.date)} 的体重记录`, 'info', {
        label: '撤销',
        onUndo: async () => {
          await addOrUpdateWeight(backup);
          const refreshed = await getWeights();
          if (refreshed.length > 0) {
            const updated = await saveProfile({ currentWeightKg: refreshed[refreshed.length - 1].weightKg });
            ctx.setProfile(updated);
          }
          await renderWeightView(container, ctx);
        },
      });
    });
  });

  container.querySelector('#btn-toggle-history')?.addEventListener('click', () => {
    weightState.showAllHistory = !weightState.showAllHistory;
    renderWeightView(container, ctx);
  });
}
