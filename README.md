# AELORIA · 蚀日

一款在浏览器里运行的原创 3D 空战动作冒险（Three.js + Vite）。你是御风者岚，骑着曦鳐「阿曜」飞行在云海之上的群岛间。逐日节当天，噬日者吞下了太阳，你要唤醒三座鸣石，把光抢回来。

世界、角色、剧情和配乐都是本项目原创。模型、贴图、音乐和音效全部在运行时由代码生成，没有任何外部美术或音频文件。

## 运行

```bash
npm install
npm run dev
```

打开 <http://localhost:5173>。`npm run build` 的产物在 `dist/`，可以直接静态托管。需要支持 WebGL2 的浏览器，建议使用独立显卡；画质可在设置里选“流畅 / 均衡 / 极致”，持续掉帧时会自动降低内部分辨率。

## 模式

- **启程**：完整战役。穿越风门 → 日蚀降临 → 净化三座鸣石（顺序自选，每座都会强化武器）→ 决战噬日者 → 黎明。有检查点。
- **无尽蚀潮**：一波强过一波，每 3 波出现蚀巢，每 5 波噬日者现身。
- **自由翱翔**：没有敌人，按 `N` 切换黄金时刻 / 星夜 / 黎明 / 日蚀。

## 操作

| 操作 | 键鼠 | 手柄 |
| --- | --- | --- |
| 飞行方向 | 鼠标（或方向键） | 右摇杆 |
| 加速 / 急刹 / 侧移 | `W` / `S` / `A` `D` | 左摇杆 |
| 灵矢连射 | 左键（或 `J`） | RT |
| 锁定，松开齐射 | 右键（或 `K`） | LT |
| 冲刺 | `Shift` | A |
| 滚转闪避（有无敌时间） | `空格` | B / RB |
| 新星 | `Q` / `F` | Y |
| 暂停 | `Esc` / `P` | Start |

几个技巧：贴着山壁飞会快速回复灵息；俯冲蓄速、爬升减速；在敌弹贴身的瞬间闪避会触发“逆风时刻”慢动作，并为新星充能。

## 代码结构

```
src/
  main.js                 主循环、流程、光照、界面绑定
  core/
    pipeline.js           渲染管线：体积云（时间累积）、雾、海面、体积光、泛光、冲击波折射、调色
    glsl.js globals.js    天空与天体着色器、天光预设、枯蚀 / 净化波
    textures.js           GPU 烘焙岩石、苔草、鳞片、天气图和 3D 云噪声
    sdf.js math.js        距离场雕刻、Surface Nets 网格化、噪声
    audio.js input.js     自适应程序化配乐与音效、键鼠手柄输入
  world/
    islandWorker.js       Worker 中雕刻浮空岛：网格、LOD、环境光遮蔽、植被散布、瀑布、碰撞场
    world.js flora.js materials.js   岛屿布局与 LOD、树木生成、地形与叶片材质
  entities/
    creatureWorker.js mount.js       曦鳐与骑手雕刻、翼面变形、披风布料
    enemies.js boss.js crystal.js shrine.js   蚀族、噬日者、晶体、鸣石祭坛
  game/
    director.js           关卡导演：过场、教学、战斗、Boss、终局
    player.js weapons.js camera.js fx.js hud.js
```

开发模式下控制台有 `dbg` 对象，可以逐帧步进（`dbg.step`）和摆机位（`dbg.view`）。
