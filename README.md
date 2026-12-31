# 衝浪模擬器

在瀏覽器裡玩的 3D 衝浪遊戲，電腦和手機都能玩。板子與人的運動由重力、水流、滑行升力和板鰭側力算出來，動作是從實際軌跡判定的，不是播放固定動畫。

**線上玩：** https://chihhhs.github.io/surf-simulator/

## 特色

- 三種浪：沙灘浪、岬角浪、礁岩管浪，可開關隨機浪況與滑行中的浪況變化
- 四種板：Longboard、Mid-length、Shortboard、Fish，各有適合的動作
- 動作：bottom turn、top turn、cutback、snap、floater、barrel、air reverse、cross step、hang five / ten 等
- Pump 加速、白花依衝擊力把人沖倒
- 8 種衝浪板花紋、4 種衝浪褲

## 操作

| | 電腦 | 手機 |
|---|---|---|
| 划水、起乘 | 按住 Space，變紅後放開 | 按住右半邊，變紅後放開 |
| 往浪頂 / 浪底 | ↑ / ↓ | 左半邊往上 / 下滑 |
| 加速 / 減速 | ← / → | 左半邊往左 / 右滑 |
| 蹲低 | 按住 Space | 按住右半邊 |
| Pump | ↑ ↓ 快速輪流按 | 左半邊上下輪流滑 |
| Cross step | E 往前、Q 往後 | 右半邊上 / 下滑 |

遊戲裡的「怎麼玩」和「動作手冊」有完整說明。

## 在自己電腦上跑

不需要安裝或建置，開一個靜態伺服器即可：

```bash
python3 -m http.server 8000
```

然後開 http://localhost:8000

## 檔案

| 檔案 | 內容 |
|---|---|
| `physics.js` | 浪形、板子受力、動作判定、輔助操控（不依賴瀏覽器） |
| `controls.js` | 鍵盤與觸控 |
| `game.js` | Three.js 畫面、人物姿勢、鏡頭、介面 |
| `character.js` | 人物模型 |
| `moves-ui.js` | 動作手冊與浪面地圖 |
| `*.test.js` | 測試，用 `node 檔名` 執行；`e2e.test.js` 需要 Playwright |

## 第三方

`three.min.js` 是 [Three.js](https://threejs.org) r149，MIT License。
