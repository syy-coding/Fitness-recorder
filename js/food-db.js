/**
 * Curated Offline Chinese + Everyday Western Food Nutrition Database (155+ items)
 * Nutrition values are per 100g edible/cooked portion (referencing China Food Composition Tables & USDA).
 * Pure ES Module — zero external dependencies.
 */

export const FOOD_CATEGORIES = Object.freeze([
  { id: 'all', label: '全部', icon: '🍽️' },
  { id: 'staple', label: '主食谷物', icon: '🍚' },
  { id: 'protein', label: '肉蛋奶豆', icon: '🍗' },
  { id: 'dish', label: '中式菜肴', icon: '🥘' },
  { id: 'fastfood', label: '快餐外食', icon: '🍜' },
  { id: 'veg_fruit', label: '蔬果沙拉', icon: '🥗' },
  { id: 'drink_snack', label: '饮品零食', icon: '☕' },
  { id: 'western', label: '西式轻食', icon: '🥪' },
]);

/**
 * Helper to construct normalized food records concisely.
 * Tuple: [id, name, aliases, category, cal, protein, carbs, fat, defaultGrams, servingLabel]
 */
function buildFoodList(rows) {
  return Object.freeze(
    rows.map(([id, name, aliases, category, caloriesPer100g, proteinPer100g, carbsPer100g, fatPer100g, defaultGrams, servingLabel]) =>
      Object.freeze({
        id,
        name,
        aliases: Object.freeze(aliases),
        category,
        caloriesPer100g,
        proteinPer100g,
        carbsPer100g,
        fatPer100g,
        defaultGrams,
        servingLabel,
      })
    )
  );
}

export const FOOD_DB = buildFoodList([
  // ==================== 主食谷物 (staple) — 26 items ====================
  ['staple_rice', '米饭（熟）', ['白米饭', '大米饭', '蒸米饭', 'mifan', 'mf', 'bmf', 'rice'], 'staple', 116, 2.6, 25.9, 0.3, 150, '1小碗(150g)'],
  ['staple_brown_rice', '糙米饭（熟）', ['糙米', '黑米饭', 'caomifan', 'cmf', 'brown rice'], 'staple', 111, 2.6, 23.0, 0.9, 150, '1小碗(150g)'],
  ['staple_multigrain_rice', '杂粮饭（熟）', ['粗粮饭', '藜麦饭', '二米饭', 'zaliangfan', 'zlf'], 'staple', 118, 3.2, 24.5, 0.8, 150, '1小碗(150g)'],
  ['staple_congee', '白米粥', ['大米粥', '稀饭', '清粥', 'baimizhou', 'bmz', 'xf', 'zhou'], 'staple', 46, 1.1, 9.9, 0.3, 250, '1碗(250g)'],
  ['staple_millet_congee', '小米粥', ['黄米粥', 'xiaomizhou', 'xmz'], 'staple', 46, 1.4, 8.4, 0.7, 250, '1碗(250g)'],
  ['staple_wholewheat_bread', '全麦面包', ['全麦吐司', '黑麦面包', 'quanmaimianbao', 'qmmb', 'qmts', 'whole wheat bread'], 'staple', 246, 9.8, 43.0, 3.4, 70, '2片(70g)'],
  ['staple_white_toast', '白吐司面包', ['吐司', '切片面包', 'baitusi', 'ts', 'mb', 'toast'], 'staple', 265, 8.5, 49.0, 3.8, 70, '2片(70g)'],
  ['staple_bagel', '原味贝果', ['贝果', 'beiguo', 'bg', 'bagel'], 'staple', 257, 10.0, 50.5, 1.6, 95, '1个(95g)'],
  ['staple_oats_dry', '纯燕麦片（干）', ['即食燕麦', '生燕麦', '麦片', 'yanmaipian', 'ymp', 'ym', 'oats'], 'staple', 377, 15.0, 66.0, 6.7, 40, '4勺(40g)'],
  ['staple_oatmeal_cooked', '燕麦粥（熟）', ['煮燕麦', '牛奶燕麦', 'yanmaizhou', 'ymz', 'oatmeal'], 'staple', 68, 2.5, 12.0, 1.4, 250, '1碗(250g)'],
  ['staple_noodles_cooked', '煮面条（熟）', ['挂面', '切面', '清汤面', 'miantiao', 'mt', 'zmt', 'noodles'], 'staple', 110, 3.6, 22.8, 0.6, 200, '1碗(200g)'],
  ['staple_soba_cooked', '荞麦面（熟）', ['荞麦面条', '黑荞麦面', 'qiaomaimian', 'qmm', 'soba'], 'staple', 99, 5.1, 21.4, 0.1, 200, '1碗(200g)'],
  ['staple_pasta_cooked', '意大利面（熟）', ['意面', '通心粉', 'yidalimian', 'ydlm', 'ym', 'pasta'], 'staple', 131, 5.0, 25.0, 1.1, 180, '1份(180g)'],
  ['staple_mantou', '白馒头', ['馒头', '大馒头', 'mantou', 'mt', 'bmt'], 'staple', 223, 7.0, 47.0, 1.1, 100, '1个(100g)'],
  ['staple_wholewheat_mantou', '全麦馒头', ['杂粮馒头', '玉米面窝头', 'quanmaimantou', 'qmmt', 'wt'], 'staple', 210, 7.8, 42.5, 1.4, 100, '1个(100g)'],
  ['staple_huajuan', '花卷', ['葱油花卷', 'huajuan', 'hj'], 'staple', 235, 6.8, 45.0, 3.0, 80, '1个(80g)'],
  ['staple_sweet_potato', '红薯（蒸/烤）', ['地瓜', '烤红薯', '番薯', 'hongshu', 'hs', 'dg', 'sweet potato'], 'staple', 90, 1.6, 20.7, 0.2, 180, '1个中等(180g)'],
  ['staple_purple_potato', '紫薯（蒸）', ['紫心红薯', 'zishu', 'zs'], 'staple', 106, 1.9, 24.1, 0.2, 150, '1个(150g)'],
  ['staple_corn', '甜玉米（煮）', ['玉米棒', '鲜玉米', '糯玉米', 'yumi', 'ym', 'tyy', 'corn'], 'staple', 112, 4.0, 22.8, 1.2, 180, '1根可食部(180g)'],
  ['staple_potato', '土豆（蒸/煮）', ['马铃薯', '洋芋', 'tudou', 'td', 'potato'], 'staple', 81, 2.0, 17.8, 0.2, 150, '1个中等(150g)'],
  ['staple_yam', '铁棍山药（蒸）', ['山药', '怀山药', 'shanyao', 'sy', 'tgsy'], 'staple', 57, 1.9, 12.4, 0.2, 150, '1段(150g)'],
  ['staple_dumpling_pork', '猪肉白菜饺子（煮）', ['水饺', '饺子', '猪肉水饺', 'jiaozi', 'jz', 'sj', 'dumpling'], 'staple', 218, 8.6, 26.5, 8.5, 200, '10个(200g)'],
  ['staple_dumpling_veg', '素三鲜饺子（煮）', ['韭菜鸡蛋饺子', '素水饺', 'susanxianjiaozi', 'ssxjz', 'sjz'], 'staple', 186, 6.8, 28.0, 5.2, 200, '10个(200g)'],
  ['staple_baozi_pork', '猪肉大葱包子', ['肉包', '鲜肉包', '大肉包', 'baozi', 'bz', 'rb'], 'staple', 227, 7.8, 30.2, 8.4, 100, '1个大包(100g)'],
  ['staple_baozi_veg', '香菇青菜包', ['素包子', '菜包', 'caibao', 'cb', 'sbz'], 'staple', 182, 5.8, 33.5, 2.8, 90, '1个(90g)'],
  ['staple_youtiao', '油条', ['炸油条', '大油条', 'youtiao', 'yt'], 'staple', 388, 6.9, 51.0, 17.6, 60, '1根(60g)'],

  // ==================== 肉蛋奶豆 (protein) — 30 items ====================
  ['protein_chicken_breast', '鸡胸肉（水煮/煎）', ['鸡胸', '即食鸡胸肉', '鸡肉', 'jixiongrou', 'jxr', 'jx', 'chicken breast'], 'protein', 133, 26.0, 1.2, 2.5, 150, '1块(150g)'],
  ['protein_chicken_thigh', '去皮鸡腿肉（熟）', ['鸡腿肉', '琵琶腿肉', 'jituirou', 'jtr', 'chicken thigh'], 'protein', 165, 24.0, 0.5, 7.2, 150, '1份(150g)'],
  ['protein_braised_chicken_leg', '卤鸡腿', ['酱鸡腿', '卤大鸡腿', 'lujitui', 'ljt'], 'protein', 198, 22.5, 3.2, 10.6, 150, '1只去骨(150g)'],
  ['protein_egg_boiled', '水煮鸡蛋', ['水煮蛋', '白水煮蛋', '鸡蛋', '煮蛋', '全蛋', 'jidan', 'jd', 'szd', 'szjd', 'egg'], 'protein', 144, 13.3, 1.1, 9.2, 55, '1个(55g)'],
  ['protein_egg_fried', '煎鸡蛋 / 荷包蛋', ['煎蛋', '太阳蛋', 'jianjidan', 'jjd', 'hbd', 'fried egg'], 'protein', 196, 13.6, 1.2, 15.0, 60, '1个(60g)'],
  ['protein_tea_egg', '茶叶蛋', ['卤蛋', '五香茶叶蛋', 'chayedan', 'cyd', 'ld'], 'protein', 151, 13.0, 2.0, 9.8, 55, '1个(55g)'],
  ['protein_egg_white', '鸡蛋白 / 蛋清', ['蛋清', '蛋白', 'danqing', 'dq', 'jdb', 'egg white'], 'protein', 52, 11.0, 0.7, 0.2, 35, '1个蛋清(35g)'],
  ['protein_lean_beef', '瘦牛肉（熟）', ['牛肉', '煎牛排瘦', 'shouniurou', 'snr', 'nr', 'beef'], 'protein', 175, 27.5, 0.5, 6.5, 120, '1份(120g)'],
  ['protein_braised_beef', '卤牛腱子', ['酱牛肉', '卤牛肉', 'niujianzi', 'njz', 'jnr'], 'protein', 162, 29.0, 2.1, 4.2, 100, '1份(100g)'],
  ['protein_fatty_beef', '肥牛卷（涮熟）', ['肥牛', '牛肉卷', 'feiniu', 'fn', 'fnj'], 'protein', 278, 18.5, 0.8, 22.4, 120, '1盘(120g)'],
  ['protein_pork_tenderloin', '猪里脊肉（熟）', ['瘦猪肉', '猪瘦肉', '里脊肉', 'zhuliji', 'zlj', 'szr', 'pork'], 'protein', 155, 25.0, 0.8, 5.6, 120, '1份(120g)'],
  ['protein_pork_ribs', '猪排骨（炖/清蒸）', ['排骨', '肋排', 'paigu', 'pg', 'zpg'], 'protein', 264, 18.3, 1.0, 20.4, 120, '4块可食部(120g)'],
  ['protein_lamb_lean', '瘦羊肉（熟）', ['羊肉', '羊腿肉', 'yangrou', 'yr', 'syr', 'lamb'], 'protein', 196, 25.5, 0.4, 10.2, 120, '1份(120g)'],
  ['protein_salmon', '三文鱼（生/煎）', ['挪威三文鱼', '三文鱼刺身', 'sanwenyu', 'swy', 'salmon'], 'protein', 208, 20.4, 0.0, 13.4, 120, '1块(120g)'],
  ['protein_cod', '银鳕鱼（清蒸）', ['鳕鱼', '鳕鱼排', 'xueyu', 'xy', 'cod'], 'protein', 95, 20.0, 0.0, 1.2, 130, '1块(130g)'],
  ['protein_basa', '巴沙鱼柳（熟）', ['龙利鱼', '巴沙鱼', 'bashayu', 'bsy', 'lly'], 'protein', 90, 16.5, 0.0, 2.4, 150, '1片(150g)'],
  ['protein_shrimp', '水煮虾仁', ['虾仁', '白灼大虾', '基围虾', 'xiaren', 'xr', 'dx', 'shrimp'], 'protein', 93, 20.6, 0.9, 0.8, 120, '1份(120g)'],
  ['protein_squid', '白灼鱿鱼', ['鱿鱼须', '花枝', 'youyu', 'yy', 'squid'], 'protein', 92, 17.0, 2.8, 1.4, 120, '1份(120g)'],
  ['protein_tuna_water', '水浸金枪鱼罐头', ['金枪鱼', '吞拿鱼', 'jinqiangyu', 'jqy', 'tny', 'tuna'], 'protein', 108, 24.5, 0.0, 0.9, 100, '1罐沥干(100g)'],
  ['protein_tofu_firm', '北豆腐 / 老豆腐', ['卤水豆腐', '豆腐', '老豆腐', 'doufu', 'df', 'bdf', 'tofu'], 'protein', 98, 12.2, 1.5, 4.8, 150, '半块(150g)'],
  ['protein_tofu_silken', '嫩豆腐 / 内酯豆腐', ['南豆腐', '日本豆腐', 'nendoufu', 'ndf', 'nzdf'], 'protein', 55, 5.2, 2.8, 2.2, 200, '半盒(200g)'],
  ['protein_tofu_dried', '五香豆腐干', ['豆干', '香干', '熏干', 'dougan', 'dg', 'xg'], 'protein', 148, 16.2, 6.0, 6.5, 80, '2片(80g)'],
  ['protein_yuba', '腐竹（泡发熟）', ['豆皮', '千张', '百叶', 'fuzhu', 'fz', 'dp', 'qz'], 'protein', 180, 18.0, 8.5, 8.2, 80, '1小碟(80g)'],
  ['protein_milk_whole', '全脂纯牛奶', ['纯牛奶', '牛奶', '鲜奶', 'niunai', 'nn', 'cnn', 'milk'], 'protein', 64, 3.2, 4.8, 3.6, 250, '1盒(250ml)'],
  ['protein_milk_skim', '脱脂牛奶', ['低脂牛奶', '脱脂奶', 'tuozhiniunai', 'tznn', 'skim milk'], 'protein', 35, 3.4, 5.0, 0.2, 250, '1盒(250ml)'],
  ['protein_yogurt_unsweetened', '无糖希腊酸奶', ['无糖酸奶', '原味酸奶', '零蔗糖酸奶', 'wutangsuannai', 'wtsn', 'sn', 'yogurt'], 'protein', 68, 7.5, 4.2, 2.4, 150, '1杯(150g)'],
  ['protein_yogurt_sweet', '原味风味酸奶（含糖）', ['老酸奶', '发酵乳', 'suannai', 'sn', 'lsn'], 'protein', 96, 3.1, 13.5, 3.2, 180, '1杯(180g)'],
  ['protein_cheese_slice', '切达芝士片', ['奶酪片', '芝士', 'zhishi', 'zs', 'nl', 'cheese'], 'protein', 310, 19.5, 3.5, 24.5, 20, '1片(20g)'],
  ['protein_whey', '乳清蛋白粉', ['蛋白粉', '增肌粉', '分离乳清', 'danbaifen', 'dbf', 'rqdbf', 'whey protein'], 'protein', 395, 78.0, 8.0, 5.5, 30, '1勺(30g)'],
  ['protein_duck_breast', '去皮鸭胸肉（熟）', ['鸭胸', '盐水鸭瘦', 'yaxiongrou', 'yxr', 'duck'], 'protein', 142, 24.5, 0.5, 4.6, 120, '1份(120g)'],

  // ==================== 中式菜肴 (dish) — 26 items ====================
  ['dish_tomato_egg', '番茄炒蛋', ['西红柿炒鸡蛋', '番茄炒鸡蛋', 'fanqiechaodan', 'fqcd', 'xhscjd'], 'dish', 112, 6.2, 5.8, 7.2, 200, '1盘(200g)'],
  ['dish_kungpao_chicken', '宫保鸡丁', ['宫爆鸡丁', 'gongbaojiding', 'gbjd'], 'dish', 178, 14.5, 8.2, 9.8, 200, '1份(200g)'],
  ['dish_stirfry_broccoli', '清炒西兰花', ['蒜蓉西兰花', '白灼西兰花', 'qingchaoxilanhua', 'qcxlh', 'xlh'], 'dish', 62, 3.5, 4.6, 3.4, 180, '1盘(180g)'],
  ['dish_yuxiang_pork', '鱼香肉丝', ['yuxiangrousi', 'yxrs'], 'dish', 186, 10.2, 11.5, 11.2, 200, '1份(200g)'],
  ['dish_pepper_pork', '青椒炒肉丝', ['青椒肉丝', '小炒肉', 'qingjiaorousi', 'qjrs', 'xcr'], 'dish', 168, 12.0, 5.2, 11.0, 200, '1份(200g)'],
  ['dish_mapo_tofu', '麻婆豆腐', ['mapodoufu', 'mpdf'], 'dish', 136, 8.2, 6.4, 8.8, 220, '1碗(220g)'],
  ['dish_braised_pork', '红烧肉', ['东坡肉', '梅菜扣肉', 'hongshaorou', 'hsr'], 'dish', 345, 12.0, 7.5, 29.5, 120, '4块(120g)'],
  ['dish_sweet_sour_ribs', '糖醋排骨', ['红烧排骨', '糖醋小排', 'tangcupaigu', 'tcpg'], 'dish', 285, 14.5, 16.0, 18.2, 150, '1份(150g)'],
  ['dish_sweet_sour_pork', '糖醋里脊', ['锅包肉', '咕噜肉', 'tangculiji', 'tclj', 'gbr'], 'dish', 268, 13.8, 22.5, 13.6, 150, '1份(150g)'],
  ['dish_boiled_beef', '水煮牛肉', ['水煮肉片', 'shuizhuniurou', 'sznr'], 'dish', 172, 16.5, 4.8, 9.8, 220, '1份含配菜(220g)'],
  ['dish_sour_fish', '酸菜鱼', ['金汤酸菜鱼', 'suancaiyu', 'scy'], 'dish', 124, 14.2, 3.5, 6.0, 250, '1份鱼肉(250g)'],
  ['dish_steamed_bass', '清蒸鲈鱼', ['清蒸鱼', '蒸鲈鱼', 'qingzhengluyu', 'qzly', 'qzy'], 'dish', 118, 19.2, 1.5, 3.8, 180, '半条可食部(180g)'],
  ['dish_white_cut_chicken', '白切鸡', ['白斩鸡', '椰子鸡肉', 'baiqieji', 'bqj', 'bzj'], 'dish', 188, 21.5, 0.8, 10.8, 150, '1份(150g)'],
  ['dish_mouthwatering_chicken', '口水鸡', ['椒麻鸡', '藤椒鸡', 'koushuiji', 'ksj'], 'dish', 202, 19.0, 3.6, 12.5, 150, '1份(150g)'],
  ['dish_garlic_greens', '蒜蓉青菜 / 空心菜', ['炒青菜', '清炒时蔬', '油麦菜', '生菜', 'suanrongqingcai', 'srqc', 'cqc', 'qcss'], 'dish', 58, 2.2, 3.4, 4.0, 180, '1盘(180g)'],
  ['dish_oyster_lettuce', '蚝油生菜', ['白灼生菜', 'haoyoushengcai', 'hysc'], 'dish', 52, 1.8, 4.2, 3.2, 180, '1盘(180g)'],
  ['dish_cucumber_salad', '凉拌拍黄瓜', ['拍黄瓜', '凉拌黄瓜', 'paihuanggua', 'phg', 'lbhg'], 'dish', 48, 1.2, 4.0, 3.0, 150, '1小碟(150g)'],
  ['dish_wood_ear_salad', '凉拌黑木耳', ['凉拌木耳', 'liangbanmuer', 'lbme', 'me'], 'dish', 66, 2.0, 7.2, 3.4, 150, '1小碟(150g)'],
  ['dish_disanxian', '地三鲜', ['红烧茄子', '烧茄子', 'disanxian', 'dsx', 'hsqz'], 'dish', 162, 2.6, 13.8, 11.0, 200, '1份(200g)'],
  ['dish_potato_shreds', '酸辣土豆丝', ['醋溜土豆丝', '炒土豆丝', 'suanlatudousi', 'sltds', 'tds'], 'dish', 118, 2.2, 16.5, 4.8, 200, '1盘(200g)'],
  ['dish_dry_fried_beans', '干煸四季豆', ['炒豆角', 'ganbiansijidou', 'gbsjd'], 'dish', 135, 3.4, 8.8, 9.6, 160, '1盘(160g)'],
  ['dish_celery_tofu', '芹菜炒香干', ['西芹百合', '芹菜豆干', 'qincaichaoxianggan', 'qccxg'], 'dish', 102, 7.8, 4.6, 5.8, 180, '1盘(180g)'],
  ['dish_chive_egg', '韭菜炒鸡蛋', ['韭菜炒蛋', 'jiucaichaodan', 'jccd'], 'dish', 132, 8.2, 3.6, 9.6, 180, '1盘(180g)'],
  ['dish_egg_fried_rice', '扬州蛋炒饭', ['蛋炒饭', '炒饭', 'danchaofan', 'dcf', 'cf'], 'dish', 175, 5.2, 24.5, 6.2, 280, '1份(280g)'],
  ['dish_century_egg_congee', '皮蛋瘦肉粥', ['肉粥', '艇仔粥', 'pidanshourouzhou', 'pdsrz'], 'dish', 62, 3.5, 8.6, 1.5, 350, '1大碗(350g)'],
  ['dish_seaweed_egg_soup', '紫菜蛋花汤', ['番茄蛋汤', '例汤', 'zicaidanhuatang', 'zcdht'], 'dish', 28, 2.2, 1.8, 1.3, 250, '1碗(250ml)'],

  // ==================== 快餐外食 (fastfood) — 20 items ====================
  ['fast_beef_noodles', '牛肉面（兰州/红烧）', ['兰州拉面', '红烧牛肉面', '牛肉拉面', 'niuroumian', 'nrm', 'lzlm'], 'fastfood', 112, 5.6, 15.8, 2.8, 450, '1碗连汤面(450g)'],
  ['fast_shaxian_noodles', '沙县花生酱拌面', ['沙县拌面', '葱油拌面', '干拌面', 'shaxianbanmian', 'sxbm', 'bm'], 'fastfood', 218, 6.8, 32.0, 7.2, 260, '1份(260g)'],
  ['fast_shaxian_dumplings', '沙县柳叶蒸饺', ['蒸饺', '鲜肉蒸饺', 'zhengjiao', 'zj', 'sxzj'], 'fastfood', 225, 8.4, 29.0, 8.2, 180, '1笼8个(180g)'],
  ['fast_malatang', '麻辣烫（清汤均衡）', ['骨汤麻辣烫', '杨国福', '张亮麻辣烫', 'malatang', 'mlt'], 'fastfood', 95, 5.2, 8.6, 4.4, 500, '1大碗(500g)'],
  ['fast_malaxiangguo', '麻辣香锅', ['干锅', '香锅', 'malaxiangguo', 'mlxg'], 'fastfood', 175, 8.8, 9.2, 11.8, 350, '1份(350g)'],
  ['fast_jianbing', '煎饼果子（单蛋薄脆）', ['煎饼', '杂粮煎饼', 'jianbingguozi', 'jbgz', 'jb'], 'fastfood', 238, 7.5, 31.0, 9.4, 240, '1套(240g)'],
  ['fast_egg_pancake', '鸡蛋灌饼', ['手抓饼加蛋', '手抓饼', 'jidanguanbing', 'jdgb', 'szb'], 'fastfood', 265, 8.2, 32.0, 11.6, 200, '1个(200g)'],
  ['fast_roujiamo', '腊汁肉夹馍', ['肉夹馍', '潼关肉夹馍', 'roujiamo', 'rjm'], 'fastfood', 274, 11.2, 31.5, 11.5, 190, '1个(190g)'],
  ['fast_liangpi', '陕西凉皮', ['擀面皮', '麻酱凉皮', 'liangpi', 'lp', 'gmp'], 'fastfood', 142, 3.8, 25.0, 3.2, 320, '1碗(320g)'],
  ['fast_luosifen', '螺蛳粉 / 桂林米粉', ['米粉', '米线', '过桥米线', 'luosifen', 'lsf', 'mf', 'mx'], 'fastfood', 126, 3.8, 19.5, 3.6, 450, '1碗(450g)'],
  ['fast_huangmenji', '黄焖鸡（不含米饭）', ['黄焖鸡米饭', 'huangmenji', 'hmj'], 'fastfood', 162, 14.5, 6.2, 8.8, 280, '1份鸡肉配菜(280g)'],
  ['fast_pork_trotter_rice', '隆江猪脚饭（整份）', ['猪脚饭', '烧腊饭', '叉烧饭', 'zhujiaofan', 'zjf', 'slf'], 'fastfood', 188, 9.2, 20.5, 7.8, 420, '1份(420g)'],
  ['fast_claypot_rice', '腊味煲仔饭', ['煲仔饭', '广式煲仔饭', 'baozifan', 'bzf'], 'fastfood', 192, 7.4, 25.8, 6.6, 380, '1煲(380g)'],
  ['fast_oden', '便利店关东煮（均衡）', ['关东煮', '萝卜魔芋丸子', 'guandongzhu', 'gdz'], 'fastfood', 78, 5.4, 8.2, 2.4, 280, '4串(280g)'],
  ['fast_wonton', '鲜肉小馄饨', ['馄饨', '云吞', '抄手', 'hundun', 'hd', 'yt', 'cs'], 'fastfood', 115, 5.2, 13.8, 4.2, 300, '1碗(300g)'],
  ['fast_xiaolongbao', '鲜肉小笼包', ['小笼包', '灌汤包', 'xiaolongbao', 'xlb'], 'fastfood', 238, 8.6, 26.8, 10.6, 180, '1笼6个(180g)'],
  ['fast_shengjian', '鲜肉生煎包', ['生煎', '锅贴', '水煎包', 'shengjianbao', 'sjb', 'gt'], 'fastfood', 278, 9.2, 31.0, 13.0, 160, '4个(160g)'],
  ['fast_hot_sour_noodles', '重庆酸辣粉', ['酸辣粉', '红薯粉', 'suanlafen', 'slf'], 'fastfood', 138, 2.4, 22.8, 4.2, 380, '1碗(380g)'],
  ['fast_duck_blood_soup', '鸭血粉丝汤', ['粉丝汤', '老鸭粉丝汤', 'yaxuefensitang', 'yxfst'], 'fastfood', 88, 4.8, 11.2, 2.6, 400, '1碗(400g)'],
  ['fast_rice_roll', '广式鸡蛋瘦肉肠粉', ['肠粉', '鸡蛋肠粉', 'changfen', 'cf'], 'fastfood', 124, 5.4, 18.6, 3.2, 260, '1份(260g)'],

  // ==================== 蔬果沙拉 (veg_fruit) — 24 items ====================
  ['vf_banana', '香蕉', ['芭蕉', '小米蕉', 'xiangjiao', 'xj', 'banana'], 'veg_fruit', 89, 1.1, 22.8, 0.3, 120, '1根去皮(120g)'],
  ['vf_apple', '苹果', ['红富士', '青苹果', 'pingguo', 'pg', 'apple'], 'veg_fruit', 53, 0.3, 13.8, 0.2, 180, '1个中等(180g)'],
  ['vf_orange', '橙子', ['脐橙', '爱媛橙', '橘子', 'chengzi', 'cz', 'jz', 'orange'], 'veg_fruit', 47, 0.9, 11.8, 0.1, 160, '1个去皮(160g)'],
  ['vf_kiwi', '猕猴桃 / 奇异果', ['金果', '绿奇异果', 'mihoutao', 'mht', 'qyg', 'kiwi'], 'veg_fruit', 61, 1.1, 14.7, 0.5, 90, '1个(90g)'],
  ['vf_strawberry', '草莓', ['丹东草莓', 'caomei', 'cm', 'strawberry'], 'veg_fruit', 32, 0.7, 7.7, 0.3, 150, '1小碗(150g)'],
  ['vf_blueberry', '蓝莓', ['鲜蓝莓', 'lanmei', 'lm', 'blueberry'], 'veg_fruit', 57, 0.7, 14.5, 0.3, 100, '1盒(100g)'],
  ['vf_grape', '葡萄 / 阳光玫瑰', ['提子', '巨峰葡萄', 'putao', 'pt', 'tz', 'grape'], 'veg_fruit', 69, 0.7, 18.1, 0.2, 150, '1小串(150g)'],
  ['vf_watermelon', '西瓜', ['麒麟瓜', 'xigua', 'xg', 'watermelon'], 'veg_fruit', 30, 0.6, 7.6, 0.2, 250, '2块去皮(250g)'],
  ['vf_dragonfruit', '火龙果', ['红心火龙果', '白心火龙果', 'huolongguo', 'hlg'], 'veg_fruit', 55, 1.1, 13.0, 0.2, 200, '半个(200g)'],
  ['vf_mango', '芒果', ['台农芒', '凯特芒', 'mangguo', 'mg', 'mango'], 'veg_fruit', 60, 0.8, 15.0, 0.4, 150, '1个果肉(150g)'],
  ['vf_pear', '雪梨 / 香梨', ['梨', '皇冠梨', '库尔勒香梨', 'li', 'xl', 'pear'], 'veg_fruit', 50, 0.4, 13.2, 0.1, 180, '1个(180g)'],
  ['vf_peach', '水蜜桃 / 油桃', ['桃子', '黄桃', 'taozi', 'tz', 'smt', 'peach'], 'veg_fruit', 42, 0.9, 10.1, 0.2, 160, '1个(160g)'],
  ['vf_cherry', '车厘子 / 樱桃', ['大樱桃', 'chelizi', 'clz', 'yt', 'cherry'], 'veg_fruit', 63, 1.1, 16.0, 0.2, 100, '12颗(100g)'],
  ['vf_pomelo', '柚子 / 西柚', ['红心柚', '蜜柚', 'youzi', 'yz', 'xy'], 'veg_fruit', 42, 0.8, 9.6, 0.2, 150, '3瓣(150g)'],
  ['vf_avocado', '牛油果', ['鳄梨', 'niuyouguo', 'nyg', 'avocado'], 'veg_fruit', 160, 2.0, 8.5, 14.7, 100, '半个大果(100g)'],
  ['vf_cucumber', '黄瓜（生）', ['水果黄瓜', '旱黄瓜', 'huanggua', 'hg', 'cucumber'], 'veg_fruit', 16, 0.8, 2.9, 0.2, 150, '1根(150g)'],
  ['vf_cherry_tomato', '圣女果 / 小番茄', ['千禧果', '小西红柿', 'shengnvguo', 'sng', 'xfq', 'cherry tomato'], 'veg_fruit', 22, 0.9, 4.8, 0.2, 150, '10颗(150g)'],
  ['vf_tomato', '番茄 / 西红柿', ['大番茄', 'fanqie', 'fq', 'xhs', 'tomato'], 'veg_fruit', 19, 0.9, 4.0, 0.2, 160, '1个(160g)'],
  ['vf_broccoli_boiled', '水煮西兰花', ['西兰花', '绿菜花', 'xilanhua', 'xlh', 'broccoli'], 'veg_fruit', 35, 3.0, 5.5, 0.4, 150, '1碗(150g)'],
  ['vf_spinach_boiled', '焯水菠菜', ['菠菜', 'bocai', 'bc', 'spinach'], 'veg_fruit', 24, 2.9, 3.8, 0.3, 150, '1碗(150g)'],
  ['vf_lettuce_salad', '生菜混合沙拉（无酱）', ['蔬菜沙拉', '绿叶沙拉', '羽衣甘蓝', '油醋沙拉', 'shala', 'sl', 'scsl', 'salad'], 'veg_fruit', 20, 1.4, 3.5, 0.2, 150, '1大碗(150g)'],
  ['vf_carrot', '胡萝卜', ['红萝卜', '水果胡萝卜', 'huluobo', 'hlb', 'carrot'], 'veg_fruit', 39, 1.0, 8.8, 0.2, 100, '1根小(100g)'],
  ['vf_mushroom', '水煮菌菇（香菇/金针菇）', ['金针菇', '香菇', '杏鲍菇', '口蘑', 'jungu', 'jg', 'xg', 'jzg', 'mushroom'], 'veg_fruit', 28, 2.6, 5.2, 0.3, 120, '1碗(120g)'],
  ['vf_edamame', '水煮毛豆', ['盐水毛豆', '毛豆仁', 'maodou', 'md', 'edamame'], 'veg_fruit', 122, 11.9, 9.9, 5.2, 100, '1小碗豆仁(100g)'],

  // ==================== 饮品零食 (drink_snack) — 23 items ====================
  ['ds_americano', '美式咖啡（无糖）', ['冰美式', '黑咖啡', '美式', 'meishi', 'ms', 'bms', 'hkf', 'americano', 'coffee'], 'drink_snack', 4, 0.2, 0.6, 0.0, 350, '1大杯(350ml)'],
  ['ds_latte_unsweetened', '拿铁咖啡（无糖）', ['冰拿铁', '热拿铁', '澳白', 'natie', 'nt', 'ab', 'latte'], 'drink_snack', 44, 2.3, 3.5, 2.3, 350, '1大杯(350ml)'],
  ['ds_oat_latte', '燕麦拿铁（无糖）', ['燕麦奶拿铁', 'yanmainatie', 'ymnt', 'oat latte'], 'drink_snack', 46, 1.0, 6.2, 1.8, 350, '1大杯(350ml)'],
  ['ds_coconut_latte', '生椰拿铁（不额外加糖）', ['生椰拿铁', '瑞幸生椰拿铁', 'shengyenatie', 'synt'], 'drink_snack', 62, 1.4, 7.6, 2.9, 350, '1大杯(350ml)'],
  ['ds_soymilk_unsweet', '无糖豆浆', ['原味豆浆', '现磨豆浆', '黑豆浆', 'wutangdoujiang', 'wtdj', 'dj', 'soy milk'], 'drink_snack', 31, 3.0, 1.6, 1.5, 300, '1杯(300ml)'],
  ['ds_soymilk_sweet', '甜豆浆', ['加糖豆浆', '永和豆浆', 'tiandoujiang', 'tdj'], 'drink_snack', 48, 2.8, 6.2, 1.4, 300, '1杯(300ml)'],
  ['ds_boba_regular', '珍珠奶茶（全糖）', ['奶茶', '波霸奶茶', '黑糖珍珠奶茶', 'zhenzhunaicha', 'zznc', 'nc', 'boba'], 'drink_snack', 92, 1.5, 16.5, 2.4, 500, '1中杯(500ml)'],
  ['ds_boba_less_sugar', '珍珠奶茶（三分糖）', ['低糖奶茶', '少糖奶茶', 'sanfentangnaicha', 'sftnc', 'dtnc'], 'drink_snack', 64, 1.5, 10.2, 2.0, 500, '1中杯(500ml)'],
  ['ds_light_milk_tea', '轻乳茶（不另外加糖）', ['伯牙绝弦', '鲜奶茶', '茉莉奶白', 'qingrucha', 'qrc', 'byjx', 'xnc'], 'drink_snack', 38, 1.2, 4.8, 1.5, 450, '1中杯(450ml)'],
  ['ds_fruit_tea', '鲜果茶（少糖）', ['多肉葡萄', '杨枝甘露', '柠檬茶', 'shuiguocha', 'sgc', 'nmc'], 'drink_snack', 52, 0.4, 12.2, 0.2, 500, '1杯(500ml)'],
  ['ds_cola', '可乐 / 含糖汽水', ['可口可乐', '百事可乐', '雪碧', 'kele', 'kl', 'xb', 'cola'], 'drink_snack', 43, 0.0, 10.6, 0.0, 330, '1听(330ml)'],
  ['ds_cola_zero', '无糖可乐 / 气泡水', ['零度可乐', '元气森林', '东方树叶', '无糖茶', 'wutangkele', 'wtkl', 'qps', 'dfsy'], 'drink_snack', 0, 0.0, 0.0, 0.0, 330, '1听/瓶(330ml)'],
  ['ds_coconut_water', '纯椰子水（无糖）', ['椰子水', '青椰', 'yezishui', 'yzs', 'coconut water'], 'drink_snack', 20, 0.2, 4.6, 0.1, 330, '1瓶(330ml)'],
  ['ds_orange_juice', '鲜榨橙汁', ['果汁', '苹果汁', 'chengzhi', 'cz', 'gz', 'juice'], 'drink_snack', 45, 0.7, 10.4, 0.2, 250, '1杯(250ml)'],
  ['ds_mixed_nuts', '每日坚果 / 混合坚果', ['坚果', '综合坚果', '干果', 'jianguo', 'jg', 'mrjg', 'nuts'], 'drink_snack', 595, 17.5, 19.0, 51.0, 25, '1小包(25g)'],
  ['ds_almonds', '原味巴旦木 / 杏仁', ['扁桃仁', '大杏仁', 'badanmu', 'bdm', 'xr', 'almonds'], 'drink_snack', 579, 21.2, 21.6, 49.9, 20, '1小把(20g)'],
  ['ds_walnuts', '原味核桃仁', ['核桃', 'hetao', 'ht', 'walnuts'], 'drink_snack', 654, 15.2, 13.7, 65.2, 20, '3颗仁(20g)'],
  ['ds_dark_chocolate', '黑巧克力（70%以上）', ['黑巧', '纯黑巧克力', 'heiqiaokeli', 'hqkl', 'hq', 'dark chocolate'], 'drink_snack', 568, 8.0, 34.0, 42.0, 15, '2小块(15g)'],
  ['ds_protein_bar', '高蛋白棒 / 能量棒', ['蛋白棒', '代餐棒', 'danbaibang', 'dbb', 'protein bar'], 'drink_snack', 365, 30.0, 36.0, 11.5, 50, '1根(50g)'],
  ['ds_potato_chips', '原味薯片', ['乐事薯片', '膨化零食', 'shupian', 'sp', 'chips'], 'drink_snack', 536, 6.5, 53.0, 33.5, 45, '1小包(45g)'],
  ['ds_soda_cracker', '苏打饼干', ['全麦饼干', '消化饼干', 'sudabinggan', 'sdbg', 'bg'], 'drink_snack', 428, 8.8, 72.0, 11.2, 30, '4片(30g)'],
  ['ds_beef_jerky', '风干牛肉干', ['手撕牛肉干', '牛肉粒', 'niurougan', 'nrg', 'beef jerky'], 'drink_snack', 310, 45.0, 11.5, 9.2, 30, '1小袋(30g)'],
  ['ds_chicken_sausage', '低脂即食鸡胸肉肠', ['鸡肉肠', '蛋白肠', 'jirouchang', 'jrc'], 'drink_snack', 132, 18.5, 5.2, 3.8, 60, '1根(60g)'],

  // ==================== 西式轻食 (western) — 16 items ====================
  ['west_caesar_salad', '鸡胸肉凯撒沙拉（含酱）', ['凯撒沙拉', '鸡肉沙拉', '轻食沙拉', 'kaisashala', 'kssl', 'jrsl'], 'western', 136, 11.5, 6.8, 7.2, 260, '1份(260g)'],
  ['west_tuna_avocado_salad', '金枪鱼牛油果沙拉', ['金枪鱼沙拉', '波奇饭', 'poke', 'jinqiangyushala', 'jqysl', 'bq'], 'western', 128, 10.8, 7.2, 6.4, 280, '1份(280g)'],
  ['west_chicken_sandwich', '鸡肉全麦三明治', ['三明治', '赛百味', '鸡胸三明治', 'sanmingzhi', 'smz', 'sandwich'], 'western', 198, 12.6, 22.5, 6.2, 180, '1份(180g)'],
  ['west_egg_ham_sandwich', '鸡蛋火腿三明治', ['火腿三明治', '厚蛋烧三明治', 'jidansanmingzhi', 'jdsmz'], 'western', 224, 10.2, 24.5, 9.4, 160, '1份(160g)'],
  ['west_beef_burger', '经典牛肉汉堡', ['汉堡', '吉士汉堡', '巨无霸', 'hanbao', 'hb', 'nrhb', 'burger'], 'western', 256, 13.5, 25.0, 11.4, 210, '1个(210g)'],
  ['west_chicken_burger', '香辣鸡腿堡', ['鸡腿堡', '板烧鸡腿堡', 'jituibao', 'jtb', 'bsjtb'], 'western', 248, 12.2, 24.8, 11.0, 200, '1个(200g)'],
  ['west_nuggets', '炸鸡块 / 麦乐鸡', ['麦乐鸡', '盐酥鸡', '鸡米花', 'zhajikuai', 'zjk', 'mlj', 'nuggets'], 'western', 296, 15.2, 16.5, 18.8, 100, '5块(100g)'],
  ['west_fries', '炸薯条', ['薯条', '大薯', '中薯', 'shutiao', 'st', 'fries'], 'western', 312, 3.4, 41.4, 14.7, 110, '1份中薯(110g)'],
  ['west_pizza_margherita', '玛格丽特披萨', ['披萨', '芝士披萨', 'pisa', 'ps', 'pizza'], 'western', 248, 10.6, 31.2, 9.0, 120, '1大片(120g)'],
  ['west_pizza_pepperoni', '培根香肠披萨', ['意式腊肠披萨', '榴莲披萨', 'peigenpisa', 'pgps'], 'western', 276, 11.8, 29.8, 12.2, 120, '1大片(120g)'],
  ['west_bolognese', '番茄肉酱意大利面', ['肉酱意面', '意面', 'roujiangyimian', 'rjym', 'bolognese'], 'western', 142, 6.8, 19.2, 4.2, 320, '1盘(320g)'],
  ['west_carbonara', '奶油培根意大利面', ['白酱意面', '培根意面', 'naiyouyimian', 'nyym', 'carbonara'], 'western', 186, 7.6, 20.5, 8.2, 300, '1盘(300g)'],
  ['west_steak', '香煎牛排（西冷/菲力）', ['牛排', '煎牛排', '黑椒牛排', 'niupai', 'np', 'steak'], 'western', 212, 26.8, 0.5, 11.2, 180, '1块(180g)'],
  ['west_roast_wings', '奥尔良烤鸡翅', ['烤鸡翅', '鸡翅中', 'kaojichi', 'kjc', 'wings'], 'western', 228, 20.5, 5.4, 13.8, 90, '2只(90g)'],
  ['west_olive_oil', '特级初榨橄榄油', ['橄榄油', '食用油', '烹调油', 'ganlanyou', 'gly', 'olive oil'], 'western', 884, 0.0, 0.0, 100.0, 10, '1瓷勺(10g)'],
  ['west_peanut_butter', '纯花生酱（无糖）', ['花生酱', '芝麻酱', 'huashengjiang', 'hsj', 'peanut butter'], 'western', 588, 25.0, 20.0, 50.0, 15, '1勺(15g)'],
]);

// Lightweight pinyin initial map for common Chinese food characters so user-added custom foods also support initials search
const COMMON_FOOD_PINYIN_INITIALS = {
  米: 'm', 饭: 'f', 面: 'm', 条: 't', 包: 'b', 子: 'z', 饺: 'j', 馒: 'm', 头: 't', 粥: 'z',
  鸡: 'j', 胸: 'x', 腿: 't', 肉: 'r', 蛋: 'd', 牛: 'n', 猪: 'z', 羊: 'y', 鱼: 'y', 虾: 'x',
  豆: 'd', 腐: 'f', 奶: 'n', 酸: 's', 茶: 'c', 咖: 'k', 啡: 'f', 拿: 'n', 铁: 't', 美: 'm',
  式: 's', 沙: 's', 拉: 'l', 菜: 'c', 青: 'q', 绿: 'l', 红: 'h', 烧: 's', 清: 'q', 蒸: 'z',
  炒: 'c', 煮: 'z', 煎: 'j', 烤: 'k', 炸: 'z', 卤: 'l', 拌: 'b', 凉: 'l', 汤: 't', 粉: 'f',
  番: 'f', 茄: 'q', 土: 't', 薯: 's', 玉: 'y', 燕: 'y', 麦: 'm', 全: 'q', 白: 'b', 黑: 'h',
  香: 'x', 蕉: 'j', 苹: 'p', 果: 'g', 橙: 'c', 蓝: 'l', 莓: 'm', 西: 'x', 瓜: 'g', 黄: 'h',
  油: 'y', 坚: 'j', 巧: 'q', 克: 'k', 力: 'l', 汉: 'h', 堡: 'b', 披: 'p', 萨: 's', 意: 'y',
  三: 's', 文: 'w', 鳕: 'x', 鲈: 'l', 麻: 'm', 辣: 'l', 烫: 't', 锅: 'g', 饼: 'b', 干: 'g',
  无: 'w', 糖: 't', 低: 'd', 脂: 'z', 高: 'g', 鲜: 'x', 瘦: 's', 肥: 'f', 蒜: 's', 蓉: 'r',
  椒: 'j', 排: 'p', 骨: 'g', 芝: 'z', 士: 's', 浆: 'j', 汁: 'z', 水: 's', 冰: 'b', 姜: 'j',
  热: 'r', 甜: 't', 咸: 'x', 素: 's', 荤: 'h', 杂: 'z', 粮: 'l', 糙: 'c', 紫: 'z', 山: 's',
  药: 'y', 莲: 'l', 藕: 'o', 芹: 'q', 韭: 'j', 菠: 'b', 生: 's', 兰: 'l', 花: 'h', 菇: 'g',
  木: 'm', 耳: 'e', 肠: 'c', 翅: 'c', 鸭: 'y', 鹅: 'e', 蟹: 'x', 贝: 'b', 蛤: 'g', 鱿: 'y',
  棒: 'b', 片: 'p', 丝: 's', 丁: 'd', 块: 'k', 丸: 'w', 卷: 'j', 吐: 't', 司: 's', 酱: 'j',
};

function getDerivedInitials(str) {
  if (!str) return '';
  let out = '';
  for (const ch of String(str)) {
    if (COMMON_FOOD_PINYIN_INITIALS[ch]) {
      out += COMMON_FOOD_PINYIN_INITIALS[ch];
    } else if (/[a-zA-Z0-9]/.test(ch)) {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/**
 * Searches curated FOOD_DB and user customFoods by name, aliases, and pinyin initials.
 * Prioritizes custom/favorite matches and exact/prefix matches.
 * @param {string} [query='']
 * @param {string} [category='all']
 * @param {Array<object>} [customFoods=[]]
 * @returns {Array<object>}
 */
export function searchFoods(query = '', category = 'all', customFoods = []) {
  const normalizedQuery = String(query || '').trim().toLowerCase();
  const normalizedCategory = String(category || 'all').trim().toLowerCase();

  // Merge customFoods + FOOD_DB with custom foods taking precedence on ID collision
  const merged = [];
  const seenIds = new Set();

  if (Array.isArray(customFoods)) {
    for (const cf of customFoods) {
      if (!cf || !cf.name) continue;
      const item = {
        ...cf,
        aliases: Array.isArray(cf.aliases) ? cf.aliases : [],
        isCustom: true,
      };
      if (item.id) seenIds.add(item.id);
      merged.push(item);
    }
  }

  for (const food of FOOD_DB) {
    if (!seenIds.has(food.id)) {
      merged.push(food);
    }
  }

  // Category filter
  const candidates = merged.filter((item) => {
    if (!normalizedCategory || normalizedCategory === 'all') return true;
    if (normalizedCategory === 'custom') return Boolean(item.isCustom);
    if (normalizedCategory === 'favorite') return Boolean(item.isFavorite);
    return item.category === normalizedCategory;
  });

  if (!normalizedQuery) {
    return candidates.sort((a, b) => {
      const aFav = a.isFavorite ? 2 : a.isCustom ? 1 : 0;
      const bFav = b.isFavorite ? 2 : b.isCustom ? 1 : 0;
      return bFav - aFav;
    });
  }

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const scored = [];

  for (let idx = 0; idx < candidates.length; idx += 1) {
    const item = candidates[idx];
    const nameLower = String(item.name || '').toLowerCase();
    const aliasesLower = (Array.isArray(item.aliases) ? item.aliases : []).map((a) => String(a).toLowerCase());
    const derivedInitials = getDerivedInitials(item.name);
    if (derivedInitials && !aliasesLower.includes(derivedInitials)) {
      aliasesLower.push(derivedInitials);
    }

    let nameScore = 0;
    if (nameLower === normalizedQuery) {
      nameScore = 120;
    } else if (nameLower.startsWith(normalizedQuery)) {
      nameScore = 90;
    } else if (nameLower.includes(normalizedQuery)) {
      nameScore = 65;
    }

    let bestAliasScore = 0;
    for (const alias of aliasesLower) {
      if (alias === normalizedQuery) {
        bestAliasScore = Math.max(bestAliasScore, 88);
      } else if (alias.startsWith(normalizedQuery)) {
        bestAliasScore = Math.max(bestAliasScore, 62);
      } else if (alias.includes(normalizedQuery)) {
        bestAliasScore = Math.max(bestAliasScore, 42);
      }
    }

    let score = Math.max(nameScore, bestAliasScore);
    if (nameScore > 0 && bestAliasScore > 0) {
      score += 5;
    }

    // Multi-token fallback (e.g., "鸡 沙拉" or "无糖 奶")
    if (score === 0 && tokens.length > 1) {
      const haystack = `${nameLower} ${aliasesLower.join(' ')}`;
      const allMatch = tokens.every((t) => haystack.includes(t));
      if (allMatch) {
        score = 35;
      }
    }

    if (score > 0) {
      if (item.isFavorite) score += 45;
      if (item.isCustom) score += 35;
      scored.push({ item, score, idx });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.item.name.length !== b.item.name.length) return a.item.name.length - b.item.name.length;
    return a.idx - b.idx;
  });

  return scored.map((entry) => entry.item);
}

/**
 * Computes calorie and macro nutrition values for a food item at the given weight in grams.
 * @param {object} food
 * @param {number} grams
 * @returns {{ calories: number, protein: number, carbs: number, fat: number, grams: number }}
 */
export function computeFoodNutrition(food = {}, grams = 100) {
  const safeGrams = Math.max(0, Number.isFinite(Number(grams)) ? Number(grams) : 0);
  const factor = safeGrams / 100;
  return {
    calories: Math.round((Math.max(0, Number(food?.caloriesPer100g) || 0)) * factor),
    protein: Math.round((Math.max(0, Number(food?.proteinPer100g) || 0)) * factor * 10) / 10,
    carbs: Math.round((Math.max(0, Number(food?.carbsPer100g) || 0)) * factor * 10) / 10,
    fat: Math.round((Math.max(0, Number(food?.fatPer100g) || 0)) * factor * 10) / 10,
    grams: Math.round(safeGrams * 10) / 10,
  };
}
