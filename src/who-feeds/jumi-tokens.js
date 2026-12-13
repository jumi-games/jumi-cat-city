// 焗米角色 token — 本作單一色票/霧度來源，官方 renderer drawJumi 只讀這裡。
// 狀態：provisional（暫定）。所有色值原封沿用 ui.js 既有寫死值搬入，
// 不是正典色票；待真貓照片對照拍板後，改這裡一處即可，renderer 不動。
// 左右定義（provisional）：以繪製座標為準——drawLeft = 繪製座標 -x 側
// （靠尾側那隻）、drawRight = +x 側（靠鼻側那隻）。何者對應角色自己的
// 左眼（cat-left）尚未拍板，不宣稱任一版為正典；拍板後只改本檔對應。
// 鐵律：兩眼都霧、程度不同（0.92 / 0.45 沿用現值）；不修好、不對稱化。
// 格式：每個 token 值獨立成行，方便盤點與角色 CI 掃描。

export const JUMI_TOKENS = {
  // 毛色（橘白）
  coat: {
    // 尾巴/四肢橘
    limbOrange:
      '#e8862e',
    // 身體主橘
    bodyOrange:
      '#f39c3c',
    // 臉部橘
    faceOrange:
      '#f7a844',
    // 白毛（尾尖/爪/肚/口鼻）
    cream:
      '#fff4e0',
    // 背部虎斑紋
    stripe:
      'rgba(180,95,25,.8)',
    // 耳內側
    innerEar:
      '#f7b8a0',
  },
  // 臉部細節（同屬外觀，一併收進 token；provisional 同上）
  face: {
    // 粉鼻
    nose:
      '#e87a8a',
    // 張嘴內部
    mouthInner:
      '#7a2c34',
    // 舌頭
    tongue:
      '#f28a9a',
    // 嘴線
    mouthLine:
      '#8a5a3a',
    // 鬍鬚
    whisker:
      'rgba(255,255,255,.85)',
  },
  // 眼睛：兩眼都霧、程度不同
  eyes: {
    // 霧下虹膜
    iris:
      '#7a9a5e',
    // 瞳孔
    pupil:
      '#2c2418',
    // 霧層漸層（rgb 三元組 + alpha 係數，實際 alpha = cloudiness * alphaScale）
    fogStops: [
      { at: 0, rgb: '235,242,248', alphaScale: 1 },
      { at: .7, rgb: '205,222,235', alphaScale: .85 },
      { at: 1, rgb: '180,205,225', alphaScale: .45 },
    ],
    // 眼睛高光
    highlight:
      'rgba(255,255,255,.9)',
    // 繪製座標 -x 側（靠尾側）霧度，沿用現值
    cloudinessDrawLeft: .92,
    // 繪製座標 +x 側（靠鼻側）霧度，沿用現值
    cloudinessDrawRight: .45,
  },
};
