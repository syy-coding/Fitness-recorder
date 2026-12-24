# 轻卡记 · 离线卡路里追踪 PWA

**轻卡记** 是一款专为 iPhone / iOS 打造的 **离线优先、零服务器成本 ($0)** 个人卡路里与体重管理应用。纯原生 HTML / CSS / ES Modules 构建，无需 Node.js、无需后端数据库，部署到 GitHub Pages 后，添加到 iPhone 主屏幕即可像原生 App 一样全屏离线运行。

- **在线访问地址（HTTPS）**：https://syy-coding.github.io/Fitness-recorder/
- **GitHub 仓库地址**：https://github.com/syy-coding/Fitness-recorder
- **自动化测试页面**：https://syy-coding.github.io/Fitness-recorder/tests/test.html

---

## 核心功能总览

1. **每日卡路里快速记录**
   - 内置 130+ 常见中餐、家常菜、主食、蛋白质、水果与饮品离线热量库，支持中文名称、别名与拼音首字母秒搜。
   - 按早餐 / 午餐 / 晚餐 / 加餐分组管理，支持自由调整克数、一键复制昨日饮食、快速自定义专属食物，以及删除撤销（Undo）。
2. **实时目标距离监控**
   - Apple Health 风格环形进度仪表盘，直观展示「还可摄入」或「已超出」热量差值，同步追踪蛋白质 / 碳水 / 脂肪三大营养素摄入进度，并附带近 7 天热量达标柱状图。
3. **拍照热量识别（在线免费 AI + 100% 离线双模式）**
   - **在线免费 AI 识别**：支持直接调用用户自备的免费 Google Gemini API（或 OpenAI 兼容接口），拍照自动拆解菜品名称、克重、热量与三大营养素，支持逐项微调后一键入账。
   - **离线模式**：飞行模式或无 API Key 时，本地对画面色彩与构图进行即时分析并推荐离线高频食物快捷点选，也可存入「离线待识别队列」，待恢复网络后一键补跑 AI 识别。
4. **体重趋势追踪与动态卡路里目标调节**
   - 基于 Mifflin-St Jeor 公式计算基础代谢（BMR）与每日总消耗（TDEE），自动绘制原始体重散点 + 7 日移动平均趋势曲线。
   - 每次记录新体重时，自动结合最新体重与近期真实减重/增重速率，动态给出科学且带安全下限保护的每日热量目标调整建议（支持自动应用或一键撤销）。
5. **iOS 离线持久化与完整数据备份**
   - 采用 Service Worker 缓存应用外壳，结合 **IndexedDB + LocalStorage 双重容灾镜像**、持久化存储授权以及一键导出 JSON 完整备份 / CSV 饮食明细，保障长期数据安全不丢失。

---

## 本地预览运行

项目为零构建纯静态应用，无需安装任何依赖，使用 macOS 自带或 Anaconda 的 `python3` 即可启动本地服务：

```bash
cd Fitness-recorder
python3 -m http.server 8080
```

随后在浏览器打开：
- 应用主页面：`http://localhost:8080/`
- 核心算法与离线存储自动化测试：`http://localhost:8080/tests/test.html`

> **提示**：由于浏览器 ES Modules 与 Service Worker 的安全策略，请通过 `http://localhost` 或 HTTPS 域名访问，不要直接双击 `file://` 打开 `index.html`。

---

## 后续自动更新与上线机制（GitHub Pages CI/CD）

本项目已配置 GitHub Actions 自动部署流水线（`.github/workflows/deploy-pages.yml`）并发布在：
- **生产地址**：https://syy-coding.github.io/Fitness-recorder/
- **源码仓库**：https://github.com/syy-coding/Fitness-recorder

### 后续修改如何自动发布？
只需在本地修改代码后提交并推送到 `main` 分支：

```bash
git add .
git commit -m "你的更新说明"
git push origin main
```

推送完成后将自动执行以下流程（约 30~60 秒生效）：
1. **自动构建发布**：GitHub Actions 自动打包静态资源并部署到 GitHub Pages（也可在仓库 **Actions → Deploy to GitHub Pages → Run workflow** 手动触发）。
2. **iPhone 离线缓存自动刷新**：部署时流水线会自动将本次提交的短 SHA 写入发布版 `sw.js` 的缓存版本名（`calorietrack-shell-<short-sha>`），而仓库本地的 `sw.js` 保持 `calorietrack-shell-v1` 便于本地调试。下次在 iPhone 联网打开「轻卡记」时，Service Worker 会自动检测新版、清理旧缓存并提示一键刷新生效，**且不会影响本机 IndexedDB 中保存的饮食与体重数据**。

---

## $0 免费部署上线指南（其他可选托管方案）

为了让 iPhone Safari 启用 **Service Worker 离线缓存**、**调用相机拍照** 以及 **添加到主屏幕**，应用需要托管在 **HTTPS** 地址上。以下三种方案均完全免费且无需维护服务器：

### 方案 A：GitHub Pages（最简单，$0）
1. 在 GitHub 创建一个新仓库（例如 `fitness-recorder`），将本项目所有文件推送至 `main` 分支根目录。
2. 进入仓库 **Settings → Pages**。
3. 在 **Build and deployment** 中选择 **Deploy from a branch**，分支选 `main`，目录选 `/ (root)`，点击 **Save**。
4. 等待 1~2 分钟，即可通过 `https://<你的用户名>.github.io/<仓库名>/` 永久免费访问（自带 HTTPS）。

### 方案 B：Cloudflare Pages（国内访问友好，$0）
1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages**。
2. 连接你的 GitHub 仓库（或直接选择 **Upload assets** 上传整个项目文件夹）。
3. 构建命令留空，输出目录填 `.`（根目录），点击部署。
4. 即可获得免费 `https://<项目名>.pages.dev` HTTPS 网址，全球 CDN 加速。

### 方案 C：Vercel（自动同步更新，$0）
1. 登录 [Vercel](https://vercel.com/) → **Add New → Project**，导入你的 GitHub 仓库。
2. Framework Preset 保持 **Other**，构建命令留空，直接点击 **Deploy**。
3. 几秒内即可获得 `https://<项目名>.vercel.app` HTTPS 地址。

---

## iPhone 添加到主屏幕（变成离线 App）

完成上方免费部署后，在 iPhone 上按以下步骤操作即可获得接近原生 App 的全屏体验：

1. 使用 iPhone 自带的 **Safari 浏览器** 打开你部署好的 HTTPS 网址（请务必用 Safari，不要用微信内置浏览器）。
2. 等待页面加载完成，点击屏幕底部工具栏中间的 **「分享」按钮**（带向上箭头的方框图标）。
3. 向上滑动分享菜单，找到并点击 **「添加到主屏幕」**（Add to Home Screen）。
4. 确认名称为 **「轻卡记」** 后，点击右上角 **「添加」**。
5. 返回 iPhone 桌面，点击翠绿色 **「轻卡记」** 图标启动：
   - 自动全屏运行，隐藏 Safari 地址栏并适配刘海屏 / 灵动岛与底部安全区；
   - 首次打开后，即便开启 **飞行模式 / 地铁无信号** 也能正常打开、记饮食、查热量库、记体重。

---

## iOS 持久化数据保护机制说明

在 iOS Safari / PWA 环境中，系统可能会在存储空间极度紧张或长期未打开网页时尝试回收站点缓存。为此，**轻卡记** 构建了四层本地数据保护防线：

1. **桌面主屏幕独立存储空间**：通过「添加到主屏幕」启动的 PWA 拥有独立于 Safari 标签页的存储上下文，比普通网页标签页更加稳定。
2. **IndexedDB + LocalStorage 双重容灾镜像**：
   - 所有饮食记录、压缩照片、体重曲线、自定义食物与个人目标均存入本地 `IndexedDB (CalorieTrackerDB)`；
   - 每次写入时，核心结构化数据会自动同步镜像至 `localStorage`，若某天 IndexedDB 异常或被重置，下次打开应用将自动从镜像无缝恢复。
3. **浏览器持久化授权（`navigator.storage.persist()`）**：启动时自动向系统申请持久化存储权限，尽可能降低被系统自动清理的风险。
4. **一键备份到 iCloud Drive / iPhone「文件」App（强烈建议）**：
   - 前往底部 **「数据设置」→「导出完整备份 (JSON)」**；
   - 在 iPhone 上会自动呼起系统原生分享菜单，直接选择 **「存储到文件 → iCloud 云盘」** 即可实现免费云端归档；
   - 更换新手机或重装后，只需点击 **「恢复备份 (导入 JSON)」** 选择智能合并或完整恢复，全部历史记录即可秒级还原。

---

## 拍照 AI 识别配置指南

本应用采用 **BYOK（自带密钥）直连模式**，不经任何第三方中转服务器，API Key 仅保存在你的本机 IndexedDB 中。

### 1. 免费申请 Google Gemini API Key（推荐，$0）
1. 在浏览器打开 [Google AI Studio](https://aistudio.google.com/apikey) 并使用 Google 账号登录。
2. 点击 **Create API key** 生成你的专属免费密钥（Gemini Flash 每日提供免费调用额度，完全满足个人一日三餐拍照识别）。
3. 打开 **轻卡记 → 底部「数据设置」→「拍照 AI 识别配置」**：
   - 服务商选择 **Google Gemini（免费额度，推荐）**；
   - 粘贴你的 API Key，模型保持默认 `gemini-2.5-flash`（若提示不可用可切换 `gemini-2.0-flash`）；
   - 点击 **「测试连接」**，提示连接成功后保存即可。

> **也支持 OpenAI 兼容接口**：如无法直连 Google，可在「数据设置」中切换为 **OpenAI 兼容接口**，填入支持视觉理解模型的服务商 Base URL（例如 OpenRouter、硅基流动等）与 API Key。

### 2. 完全无网 / 不配置 API Key 怎么用？
- **无需配置任何 Key 也能正常使用拍照页面！**
- 拍摄或选择餐食照片后，系统会自动在本地进行离线画面分析，明确标注为「离线画面参考」，并根据色调特征给出常见食物快捷点选标签，你可以直接点选或搜索离线食物库快速拼凑这一餐。
- 如果在地铁、飞机或弱网环境下拍了照片，可点击 **「存入离线待识别队列」** 将压缩后的照片安全保存在本机；等回到 Wi-Fi 环境后，打开「拍照识别」页即可对队列中的照片一键重新发起 AI 识别。
