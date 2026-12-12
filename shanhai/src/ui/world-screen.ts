/**
 * 世界界面：HUD（银两/背包/任务追踪）、对话框、大地图探索，
 * 与战斗界面互相衔接（遇敌 → 战斗 → 结算奖励 → 回地图）。
 */
import { BattleScreen, type BattleHooks } from './battle-screen';
import { MONSTERS, SKILLS } from '../core/content';
import type { BattleOptions } from '../core/battle';
import type { GameState, MapExit } from '../core/world';
import {
  ALLOC_INFO,
  BAG_CAP,
  COMPANION_CAP,
  COMPANION_TEMPLATES,
  FUSE_COST,
  HIRE_COST,
  QUESTS,
  REFINE_COST,
  WORLD_MAPS,
  companionSpec,
  dismissCompanion,
  fusePets,
  hireCompanion,
  activePet,
  activeQuest,
  acceptQuest,
  claimQuest,
  dialogueFor,
  expNeeded,
  isEquippedAnywhere,
  learnSkill,
  petBase,
  petEquipBonus,
  petExpNeeded,
  petUnitSpec,
  questReady,
  registerBattleInventory,
  isMapActive,
  saveGame,
  sellEquipment,
  settleBattle,
  skillLevel,
  totalBonus,
  useRespecPill,
} from '../core/world';
import {
  PET_EQUIP_SLOTS, describeItem, rerollAffixes, hasRareAffix, sellValue,
  SLOT_NAMES, STAT_NAMES, type EquipSlot, type EquipmentItem,
} from '../core/equipment';
import { SKILL_MAX_LEVEL, describeSkillAt, effectiveSkill, skillUpgradeCost } from '../core/skill';
import { classById } from '../core/content';
import type { AllocStats } from '../core/world';

/** 四维已加点数的加成文案 */
const ALLOC_BONUS_TEXT: Record<keyof AllocStats, (n: number) => string> = {
  str: (n) => `攻+${n * 2}`,
  vit: (n) => `气血+${n * 12} 防+${n}`,
  int: (n) => `法+${n * 2} 法力+${n * 8}`,
  agi: (n) => `速+${n * 2}`,
};
import { nextAutoAction } from '../core/autoplay';
import { ICON_ART, artUrl } from '../core/art';
import { WorldRenderer } from '../render/world-renderer';
import { MapPanel } from './map-panel';
import { audio } from '../audio/audio';
import { h } from './dom';

/** 挂机总开关：模块级状态，切图 / 战斗返回重建 WorldScreen 时保持；刷新页面后重置为关 */
let autoPlayEnabled = false;

/** 特定地图 NPC 的专属剧情对话（安全图，不参与悬赏链） */
const MAP_NPC_LORE: Record<string, { title: string; text: string; btn: string }> = {
  yuxugong: {
    title: '昆仑山 · 玉虚宫',
    text: '元始天尊端坐云台：「西方杀劫已起，成汤当灭，周室当兴。你既为西岐效力，便随子牙好好修行——封神榜上，自有你的名字。」',
    btn: '叩谢圣训',
  },
  chentangguan: {
    title: '陈塘关 · 总兵府',
    text: '李靖抚须叹道：「犬子哪吒闹海闯祸，幸得乾元山莲花化身重塑真身，如今随师修行去了。壮士若沿横街走走，替老夫看看这海滨关城的太平。」',
    btn: '告辞',
  },
  qianyuan: {
    title: '乾元山 · 金光洞',
    text: '太乙真人拂尘一扫，金光满洞：「哪吒这顽童又惹祸去了？无妨无妨，莲花化身已固，乾坤圈混天绫皆归其手。道友从陈塘关来，可替老夫带句话——让他常回家看看他爹娘。」',
    btn: '领受法旨',
  },
  jinaodao: {
    title: '金鳌岛 · 碧游宫',
    text: '通天教主端坐碧游宫前：「我截教有教无类，门下万千仙才。尔既助西岐伐商，何必与妖修刀兵相见？罢了罢了——各有各的天数，你既上得岛来，便去瞧瞧这东海仙岛气象。」',
    btn: '敬聆教诲',
  },
  zhaoge: {
    title: '朝歌城 · 街口',
    text: '比干掩面疾走，低声道：「大王一味宠信妲己，酒池肉林、炮烙虿盆，忠臣尽戮……老臣这颗心，早已凉透了。壮士快快离城，此地妖氛正盛，缓步则祸至。」',
    btn: '谨遵忠告',
  },
  nvwagong: {
    title: '女娲宫 · 娲皇大殿',
    text: '女娲娘娘凤目微阖：「纣王题诗渎我，故遣千年狐妖败其基业——劫数既满，妲己的因果也该了结了。壮士既伐商有功，且去：善恶忠奸，自有封神榜评说。」',
    btn: '叩谢娘娘',
  },
  panxi: {
    title: '磻溪 · 钓台',
    text: '武吉挑着柴担笑道：「子牙先生当年就在这溪边直钩垂钓——愿者上钩嘛！文王访得先生，西岐方有今日。俺如今也随先生学兵法了，壮士若去西岐，替俺向先生问安。」',
    btn: '会心一笑',
  },
  fengmingshan: {
    title: '凤鸣山 · 凤鸣台',
    text: '散宜生拱手道：「凤凰鸣于岐山，周室将兴——此乃天意！如今大王拜将伐商，凤鸣再起，正是应验之时。壮士此去五关，一路珍重。」',
    btn: '承君吉言',
  },
  xidacamp: {
    title: '西岐大营 · 中军帐',
    text: '南宫适按刀而立：「大军已聚，粮秣如山，只待一声号令便攻关五关！壮士若愿随军，先去界牌关探探妖兵虚实——那关前妖氛，比传闻中还重三分。」',
    btn: '愿效犬马',
  },
  jizhou: {
    title: '冀州 · 侯府',
    text: '苏护长叹一声：「纣王纳妃夺我女儿妲己……岂料竟是千年狐妖借体成形，祸乱朝纲！老夫反出朝歌，誓不与昏君同流。壮士伐商，冀州愿为后援。」',
    btn: '感佩侯爷',
  },
  yanshan: {
    title: '燕山 · 栈道',
    text: '雷震子双肋风雷翅微振：「云中子师父在终南山炼气，我奉命下山助武王伐商！壮士，临潼关妖兵凶悍，我风雷翅一展，便送你一程——关前保重！」',
    btn: '借将吉言',
  },
  zhongnanshan: {
    title: '终南山 · 洞府',
    text: '云中子抚松而笑：「昔日我曾进松木巨阙除妖，可惜纣王无福，留不住那口神剑。如今巨阙虽折，正道犹存——壮士此去渑池，那守将妖法诡谲，切莫轻敌。」',
    btn: '谨记仙训',
  },
  emeishan: {
    title: '峨眉山 · 罗浮洞',
    text: '赵公明黑虎鞭横膝：「吾乃截教门下赵公明！申公豹道友邀我下山助商，然吾观纣王无道，心实不喜。也罢——洞中财宝，壮士若看得上眼，只管取用，权当结个善缘。」',
    btn: '多谢洞主',
  },
};

export class WorldScreen {
  private root: HTMLElement;
  private gs: GameState;
  private hooks: { onExitToSetup: () => void };
  private renderer: WorldRenderer | null = null;
  private map = WORLD_MAPS.taoyuan;

  private mapNameEl!: HTMLElement;
  private silverEl!: HTMLElement;
  private invEl!: HTMLElement;
  private petEl!: HTMLElement;
  private levelEl!: HTMLElement;
  private questEl!: HTMLElement;
  private dialogueEl!: HTMLElement;
  private petPanelEl!: HTMLElement;
  private bagPanelEl!: HTMLElement;
  private allocPanelEl!: HTMLElement;
  private skillPanelEl!: HTMLElement;
  private tavernPanelEl!: HTMLElement;
  private mapPanel: MapPanel | null = null;
  /** 舆图点图跳转：寻路去土行孙身旁后要去的地图（抵达即执行，改道即作废） */
  private pendingTeleport: string | null = null;
  private mapBtn: HTMLButtonElement | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  private constructor(root: HTMLElement, gs: GameState, hooks: { onExitToSetup: () => void }) {
    this.root = root;
    this.gs = gs;
    this.hooks = hooks;
    // 存档兑底：地图不存在或打样期隐藏（如旧档停在未开放图）→ 回主城西岐落在姜子牙身旁
    if (!isMapActive(gs.mapId)) {
      const npc = WORLD_MAPS.taoyuan.npc;
      gs.mapId = 'taoyuan';
      gs.px = npc ? npc.x : 4096;
      gs.py = npc ? npc.y + 64 : 2100;
      saveGame(gs);
    }
    this.map = WORLD_MAPS[gs.mapId] ?? WORLD_MAPS.taoyuan;
  }

  static async create(root: HTMLElement, gs: GameState, hooks: { onExitToSetup: () => void }): Promise<WorldScreen> {
    const screen = new WorldScreen(root, gs, hooks);
    audio.setScene('world');
    screen.buildSkeleton();
    screen.renderer = await WorldRenderer.create(screen.sceneHost, screen.map, gs, {
      onEncounter: (group, groupKey) => screen.onEncounter(group, groupKey),
      onNpc: () => screen.openDialogue(),
      onTavern: () => screen.openTavern(),
      onTeleporter: () => screen.onTeleporterTouch(),
      onExit: (exit) => screen.travel(exit),
    });
    screen.refreshHud();
    // 切图 / 战斗返回都会重建 WorldScreen，调试句柄必须跟着换新实例
    if (import.meta.env.DEV) {
      screen.bindDebug();
      // 开发态截图辅助：?at=x,y 直接把角色落到指定世界坐标
      const params = new URLSearchParams(location.search);
      const at = params.get('at');
      if (at) {
        const [x, y] = at.split(',').map(Number);
        if (Number.isFinite(x) && Number.isFinite(y)) screen.debugTeleport(x, y);
      }
      // ?view=overview 缩小视口俯瞰整块街区；?view=scale,x,y 指定缩放与聚焦点（转角近景）
      const view = params.get('view');
      if (view === 'overview') screen.renderer?.debugView(0.17, 4096, 2048);
      else if (view) {
        const [s, x, y] = view.split(',').map(Number);
        if (Number.isFinite(s)) screen.renderer?.debugView(s, Number.isFinite(x) ? x : undefined, Number.isFinite(y) ? y : undefined);
      }
      // ?shot=1 纯画布截图模式；?walkfps=N 自动沿主街走动 N 秒并采样帧率
      if (params.get('shot') === '1') screen.enterShotMode();
      if (params.get('stats') === '1') {
        window.setTimeout(() => {
          const info = screen.renderer?.debugInfo();
          if (info) console.log('[iso-stats]', JSON.stringify(info));
        }, 1200);
      }
      const walkfps = Number(params.get('walkfps'));
      if (Number.isFinite(walkfps) && walkfps > 0) {
        void screen.renderer?.debugWalkFps(walkfps * 1000).then((r) => {
          (window as unknown as Record<string, unknown>).__fpsReport = r;
          console.log('[walk-fps]', JSON.stringify(r));
        });
      }
    }
    if (autoPlayEnabled) screen.scheduleAutoStep(650);
    return screen;
  }

  /** 开发模式：暴露当前世界实例的调试句柄（供浏览器自动化 / 手动排查） */
  private bindDebug(): void {
    (window as unknown as Record<string, unknown>).__shanhai = {
      state: () => this.getState(),
      playerPos: () => this.playerPos(),
      info: () => this.debugInfo(),
      moveTo: (x: number, y: number) => this.debugMoveTo(x, y),
      teleport: (x: number, y: number) => this.debugTeleport(x, y),
      view: (scale: number, x?: number, y?: number) => this.renderer?.debugView(scale, x, y),
      fpsWalk: (ms: number) => this.renderer?.debugWalkFps(ms),
      /** 调试：列出某世界坐标附近构件单元的实际渲染位置（对齐排查用） */
      unitsNear: (x: number, y: number, r = 400) => this.renderer?.debugUnitsNear(x, y, r),
    };
  }

  /** DEV 截图模式：隐藏 HUD/对话，画布铺满视口（外框品红色，裁剪脚本据此定位画布矩形） */
  private enterShotMode(): void {
    document.body.classList.add('shot-mode');
    document.body.style.overflow = 'hidden';
  }

  private sceneHost!: HTMLElement;

  private allocBtn!: HTMLButtonElement;
  private autoBtn!: HTMLButtonElement;
  private autoTimer: number | null = null;

  private buildSkeleton(): void {
    this.root.innerHTML = '';
    this.mapNameEl = h('b', {}, this.map.name);
    this.silverEl = h('span', {}, '');
    this.invEl = h('span', {}, '');
    this.petEl = h('span', {}, '');
    this.levelEl = h('span', {}, '');
    this.questEl = h('span', { class: 'quest-chip' }, '');
    this.dialogueEl = h('div', { class: 'dialogue quest-panel', style: 'display:none' });
    this.petPanelEl = h('div', { class: 'dialogue', style: 'display:none' });
    this.bagPanelEl = h('div', { class: 'dialogue', style: 'display:none' });
    this.allocPanelEl = h('div', { class: 'dialogue', style: 'display:none' });
    this.skillPanelEl = h('div', { class: 'dialogue', style: 'display:none' });
    this.tavernPanelEl = h('div', { class: 'dialogue', style: 'display:none' });
    this.sceneHost = h('div', { class: 'scene-host' });
    // 舆图：hooks 全部惰性读取渲染器，create 完成前也安全
    this.mapPanel = new MapPanel(this.map, {
      getPlayer: () => this.renderer?.getPlayerPos() ?? { x: this.gs.px, y: this.gs.py },
      getTarget: () => this.renderer?.getTargetPos() ?? { x: this.gs.px, y: this.gs.py },
      getMonsters: () => this.renderer?.monsterPositions() ?? [],
      getOverview: () => this.renderer?.overviewData() ?? null,
      goto: (p) => this.renderer?.moveTo(p.x, p.y),
      teleportVia: (mapId) => this.teleportViaNpc(mapId),
      toast: (text) => this.toast(text),
    });
    this.allocBtn = h('button', {
      class: 'btn small',
      onclick: () => this.toggleAllocPanel(),
    }, '✨ 淬灵');

    this.autoBtn = h('button', {
      class: 'btn small',
      onclick: () => this.toggleAutoPlay(),
    }, autoPlayEnabled ? '🤖 挂机 开' : '🤖 挂机 关');
    this.autoBtn.classList.toggle('auto-on', autoPlayEnabled);

    const soundBtn = h('button', {
      class: 'btn small',
      onclick: () => {
        const m = audio.toggleMute();
        soundBtn.textContent = m ? '🔇 音效' : '🔊 音效';
        audio.play('click');
      },
    }, audio.isMuted() ? '🔇 音效' : '🔊 音效');

    this.root.append(
      h('div', { class: 'hud' },
        h('div', { class: 'btitle', style: 'font-size:17px' }, '⚔ ', this.mapNameEl),
        h('span', { class: 'spacer' }),
        this.levelEl,
        this.silverEl,
        this.invEl,
        this.petEl,
        h('span', { class: 'spacer' }),
        this.questEl,
        h('button', { class: 'btn small', onclick: () => this.openQuestBoard() }, '📜 悬赏'),
        this.mapBtn = h('button', {
          class: 'btn small map-btn', title: '查看舆图（快捷键 M）',
          onclick: () => this.toggleMapPanel(),
        }, '🗺 舆图 (M)'),
        this.autoBtn,
        this.allocBtn,
        h('button', { class: 'btn small', onclick: () => this.toggleSkillPanel() }, '📜 道法'),
        h('button', { class: 'btn small', onclick: () => this.togglePetPanel() }, '🐾 灵兽'),
        h('button', { class: 'btn small', onclick: () => this.toggleBagPanel() }, '🎒 乾坤囊'),
        soundBtn,
        h('button', { class: 'btn small', onclick: () => this.backToSetup() }, '💾 卷宗'),
      ),
      this.sceneHost,
      this.petPanelEl,
      this.bagPanelEl,
      this.allocPanelEl,
      this.skillPanelEl,
      this.tavernPanelEl,
      this.dialogueEl,
      this.mapPanel.el,
    );

    // 快捷键：M 开关舆图（输入框聚焦时不触发）
    this.keyHandler = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        this.toggleMapPanel();
      }
    };
    document.addEventListener('keydown', this.keyHandler);
  }

  /** 统一销毁地图面板与全局键盘监听（战斗衔接 / 切图 / 回主菜单共用） */
  private teardownWorldUi(): void {
    this.mapPanel?.dispose();
    if (this.keyHandler) {
      document.removeEventListener('keydown', this.keyHandler);
      this.keyHandler = null;
    }
  }

  // ===== 舆图（地图查看 + 点图寻路） =====

  private toggleMapPanel(): void {
    if (!this.mapPanel) return;
    if (this.mapPanel.isOpen) { this.mapPanel.hide(); }
    else {
      this.closePanels();
      this.mapPanel.show();
    }
    this.mapBtn?.classList.toggle('active', this.mapPanel.isOpen);
    audio.play('click');
  }

  // ===== 挂机（自动寻路 + 自动战斗 + 跨图巡游） =====

  private toggleAutoPlay(): void {
    autoPlayEnabled = !autoPlayEnabled;
    this.refreshAutoBtn();
    audio.play('click');
    if (autoPlayEnabled) {
      this.toast('挂机开启：自动寻路 → 自动战斗 → 自动交任务');
      this.scheduleAutoStep();
    } else {
      this.clearAutoStep();
      this.toast('挂机已停止');
    }
  }

  private refreshAutoBtn(): void {
    if (!this.autoBtn) return;
    this.autoBtn.textContent = autoPlayEnabled ? '🤖 挂机 开' : '🤖 挂机 关';
    this.autoBtn.classList.toggle('auto-on', autoPlayEnabled);
  }

  private clearAutoStep(): void {
    if (this.autoTimer !== null) {
      window.clearTimeout(this.autoTimer);
      this.autoTimer = null;
    }
  }

  private stopAuto(reason: string): void {
    autoPlayEnabled = false;
    this.refreshAutoBtn();
    this.clearAutoStep();
    this.toast(`挂机结束：${reason}`);
  }

  private scheduleAutoStep(delay = 420): void {
    this.clearAutoStep();
    this.autoTimer = window.setTimeout(() => {
      this.autoTimer = null;
      if (autoPlayEnabled) this.runAutoStep();
    }, delay);
  }

  /** 自动执行当前长老对话里的动作（接任务 / 领赏）；无可执行动作时什么都不做，幂等 */
  private performAutoQuest(): void {
    const d = dialogueFor(this.gs);
    const act = d.actions.find((a) => a.kind !== 'close');
    if (act?.kind === 'accept') {
      acceptQuest(this.gs);
      this.toast('挂机：自动接取任务');
    } else if (act?.kind === 'claim') {
      const r = claimQuest(this.gs);
      this.toast(`挂机：自动交付任务，赏银 ${r.silver}`);
    }
    this.refreshHud();
  }

  private runAutoStep(): void {
    if (!autoPlayEnabled || !this.renderer) return;
    const pos = this.renderer.getPlayerPos();
    const action = nextAutoAction(this.gs, pos);
    if (action.kind === 'stop') { this.stopAuto(action.reason); return; }
    // 已到长老附近就直接交付，不依赖渲染器的靠近触发（避免站在原地空等）
    if (action.kind === 'quest' && Math.hypot(pos.x - action.target.x, pos.y - action.target.y) < 130) {
      this.performAutoQuest();
      this.scheduleAutoStep(420);
      return;
    }
    // 怪物会游荡，追它们的当前位置而不是出生点
    const target = action.kind === 'fight'
      ? (this.renderer.monsterPosFor(action.spawnIndex) ?? action.target)
      : action.target;
    this.renderer.moveTo(target.x, target.y);
    // 周期性重新决策：追游荡的怪、到达后继续下一组 / 切图
    this.scheduleAutoStep(1600);
  }

  // ===== 酒馆（组队同伴） =====

  private openTavern(): void {
    if (autoPlayEnabled) return;
    this.closePanels();
    this.renderTavernPanel();
  }

  private renderTavernPanel(): void {
    this.tavernPanelEl.innerHTML = '';
    this.tavernPanelEl.style.display = '';
    const rows = h('div', { class: 'bag-list' });

    rows.append(h('div', { class: 'bag-row' },
      h('span', { class: 'bag-slot' }, '当前队伍'),
      h('span', { class: 'bag-item', style: 'color:#a3937a' },
        `${this.gs.playerName} ＋ 出战召唤兽 ＋ ${this.gs.companions.length}/${COMPANION_CAP} 名同伴`),
    ));
    for (const c of this.gs.companions) {
      const t = COMPANION_TEMPLATES.find((x) => x.id === c.templateId);
      const spec = companionSpec(c);
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, `Lv.${c.level}`),
        h('span', { class: 'bag-item' },
          `${spec.emoji} ${spec.name} ｜ 攻${spec.stats.atk} 气血${spec.stats.hp} ｜ ${t?.desc ?? ''}`),
        h('button', {
          class: 'btn small',
          onclick: () => {
            const r = dismissCompanion(this.gs, c.uid);
            this.toast(r.ok ? `${spec.name} 离队了` : (r.reason ?? '无法解雇'));
            this.refreshHud();
            this.renderTavernPanel();
          },
        }, '解雇'),
      ));
    }
    rows.append(h('div', { class: 'bag-sep' }));
    for (const t of COMPANION_TEMPLATES) {
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, `${HIRE_COST} 银`),
        h('span', { class: 'bag-item' }, `${classById(t.classId).emoji} ${t.name} ｜ ${t.desc}`),
        h('button', {
          class: 'btn small',
          disabled: this.gs.companions.length >= COMPANION_CAP || this.gs.silver < t.price,
          onclick: () => {
            const r = hireCompanion(this.gs, t.id);
            this.toast(r.ok ? `${t.name} 加入队伍！` : (r.reason ?? '无法雇佣'));
            this.refreshHud();
            this.renderTavernPanel();
          },
        }, '雇佣'),
      ));
    }

    this.tavernPanelEl.append(
      h('div', { class: 'dname' }, `【西岐酒肆】雇佣同道（最多 ${COMPANION_CAP} 名）· 同道不食经验，境界始终跟随少侠`),
      rows,
      h('div', { style: 'text-align:right;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => { this.tavernPanelEl.style.display = 'none'; } }, '关闭'),
      ),
    );
  }

  // ===== 宠物栏 =====

  private togglePetPanel(): void {
    if (this.petPanelEl.style.display !== 'none') {
      this.petPanelEl.style.display = 'none';
      return;
    }
    this.closePanels();
    this.renderPetPanel();
  }

  private renderPetPanel(): void {
    this.petPanelEl.innerHTML = '';
    this.petPanelEl.style.display = '';
    const rows = h('div', { class: 'bag-list' });
    for (const inst of this.gs.petInstances) {
      const spec = petUnitSpec(inst);
      const expText = `经验 ${inst.exp}/${petExpNeeded(inst.level)}`;
      const skillText = spec.skillIds.map((id) => SKILLS[id]?.name ?? id).join('·');
      const growthText = inst.growth ? ` ×${inst.growth.toFixed(2)}` : '';
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, `Lv.${inst.level}`),
        h('span', { class: 'bag-item' },
          h('span', {}, `${spec.emoji} ${spec.name}${growthText}`),
          h('span', { style: 'color:#a3937a;font-size:12px;margin-left:8px' },
            `攻${spec.stats.atk} 气血${spec.stats.hp} · ${expText} · ${skillText}`),
        ),
        h('button', {
          class: this.gs.activePetUid === inst.uid ? 'btn primary small' : 'btn small',
          onclick: () => {
            this.gs.activePetUid = inst.uid;
            saveGame(this.gs);
            this.refreshHud();
            this.renderPetPanel();
            this.toast(`出战召唤兽：${spec.name} Lv.${inst.level}`);
          },
        }, this.gs.activePetUid === inst.uid ? '出战中' : '出战'),
      ));
    }

    // 炼妖：两只非出战召唤兽 → 一只新个体
    const candidates = this.gs.petInstances.filter((p) => p.uid !== this.gs.activePetUid);
    const mkSelect = (): HTMLSelectElement => {
      const sel = h('select', { class: 'name-input' }) as HTMLSelectElement;
      for (const p of candidates) {
        sel.append(h('option', { value: p.uid }, `${petBase(p.defId).name} Lv.${p.level}`));
      }
      return sel;
    };
    const selA = mkSelect();
    const selB = mkSelect();
    if (selB.options.length > 1) selB.selectedIndex = 1;
    const fuseBlock = h('div', { class: 'bag-list' },
      h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, '⚗ 合灵'),
        h('span', { class: 'bag-item', style: 'color:#a3937a;font-size:12px' },
          `两只非出战召唤兽合成一只 · 花费 ${FUSE_COST} 银 · 物种二选一 / 等级取高 / 技能继承 / 随机成长`),
      ),
      candidates.length >= 2
        ? h('div', { class: 'bag-row' }, selA, h('span', { class: 'bag-slot' }, '＋'), selB,
            h('button', {
              class: 'btn small',
              onclick: () => {
                const r = fusePets(this.gs, selA.value, selB.value);
                if (!r.ok) { this.toast(r.reason ?? '炼妖失败'); return; }
                this.toast(r.lines.join(' ｜ '));
                this.refreshHud();
                this.renderPetPanel();
              },
            }, '开始炼妖'))
        : h('div', { class: 'bag-row' },
            h('span', { class: 'bag-item', style: 'color:#a3937a' }, '至少需要 2 只非出战召唤兽（去野外捕捉吧）')),
    );

    this.petPanelEl.append(
      h('div', { class: 'dname' }, '【灵兽】出战灵兽历战可得经验升级'),
      rows,
      fuseBlock,
      h('div', { style: 'text-align:right;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => this.togglePetPanel() }, '关闭'),
      ),
    );
  }

  private petSpec(): ReturnType<typeof petUnitSpec> | null {
    const inst = activePet(this.gs);
    return inst ? petUnitSpec(inst) : null;
  }

  // ===== 加点（潜能） =====

  private toggleAllocPanel(): void {
    if (this.allocPanelEl.style.display !== 'none') {
      this.allocPanelEl.style.display = 'none';
      return;
    }
    this.closePanels();
    this.renderAllocPanel();
  }

  private renderAllocPanel(): void {
    this.allocPanelEl.innerHTML = '';
    this.allocPanelEl.style.display = '';
    const bonus = totalBonus(this.gs);
    const rows = h('div', { class: 'bag-list' });
    for (const info of ALLOC_INFO) {
      const allocated = this.gs.stats[info.key as keyof AllocStats];
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, info.name),
        h('span', { class: 'bag-item' },
          `已加 ${allocated} 点 ｜ ${info.desc} ｜ 当前加成 ${ALLOC_BONUS_TEXT[info.key](allocated)}`),
        h('button', {
          class: 'btn small',
          disabled: this.gs.potential <= 0,
          onclick: () => this.allocate(info.key, 1),
        }, '+'),
        h('button', {
          class: 'btn small',
          disabled: allocated <= 0,
          onclick: () => this.allocate(info.key, -1),
        }, '−'),
      ));
    }
    this.allocPanelEl.append(
      h('div', { class: 'dname' }, '【灵根淬炼】剩余潜能点：' + this.gs.potential),
      rows,
      h('div', { class: 'bag-row', style: 'margin-top:6px' },
        h('span', { class: 'bag-item', style: 'color:#a3937a' },
          `当前总加成：攻+${bonus.atk} 防+${bonus.def} 法+${bonus.mag} 速+${bonus.spd} 气血+${bonus.hp} 法力+${bonus.mp}（含装备，下一场战斗生效）`),
      ),
      h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, '洗点丹'),
        h('span', { class: 'bag-item' }, `持有 ×${this.gs.inv.respec ?? 0} ｜ 使用后清空四维加点、全额退还潜能点`),
        h('button', {
          class: 'btn small',
          disabled: (this.gs.inv.respec ?? 0) <= 0
            || (this.gs.stats.str + this.gs.stats.vit + this.gs.stats.int + this.gs.stats.agi) <= 0,
          onclick: () => this.doRespec(),
        }, '使用'),
      ),
      h('div', { style: 'text-align:right;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => this.toggleAllocPanel() }, '关闭'),
      ),
    );
  }

  private doRespec(): void {
    const r = useRespecPill(this.gs);
    this.toast(r.ok ? '洗点成功：潜能点已全额退还' : (r.reason ?? '无法使用洗点丹'));
    this.refreshHud();
    this.renderAllocPanel();
  }

  private allocate(key: keyof AllocStats, delta: number): void {
    if (delta > 0) {
      if (this.gs.potential <= 0) return;
      this.gs.potential--;
      this.gs.stats[key]++;
    } else {
      if (this.gs.stats[key] <= 0) return;
      this.gs.stats[key]--;
      this.gs.potential++;
    }
    saveGame(this.gs);
    this.refreshHud();
    this.renderAllocPanel();
  }

  // ===== 师门修炼 =====

  private toggleSkillPanel(): void {
    if (this.skillPanelEl.style.display !== 'none') {
      this.skillPanelEl.style.display = 'none';
      return;
    }
    this.closePanels();
    this.renderSkillPanel();
  }

  private renderSkillPanel(): void {
    this.skillPanelEl.innerHTML = '';
    this.skillPanelEl.style.display = '';
    const cls = classById(this.gs.classId);
    const rows = h('div', { class: 'bag-list' });
    for (const skillId of cls.skillIds) {
      const base = SKILLS[skillId];
      const lvl = skillLevel(this.gs, skillId);
      const e = effectiveSkill(base, lvl);
      const maxed = lvl >= SKILL_MAX_LEVEL;
      const cost = skillUpgradeCost(lvl);
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, `Lv.${lvl}`),
        h('span', { class: 'bag-item' },
          h('span', {}, `【${base.name}】`),
          h('span', { style: 'color:#a3937a;font-size:12px' }, describeSkillAt(base, lvl) + `（耗蓝 ${e.mpCost}）`),
        ),
        maxed
          ? h('span', { class: 'bag-item', style: 'color:#b8892f' }, '已满级')
          : h('button', {
              class: 'btn small',
              title: `修炼到 Lv.${lvl + 1}：银两 ${cost.silver} + 潜能 ${cost.potential}`,
              onclick: () => {
                const r = learnSkill(this.gs, skillId);
                if (!r.ok) this.toast(r.reason ?? '无法修炼');
                else this.toast(`【${base.name}】修炼至 Lv.${lvl + 1}！`);
                this.refreshHud();
                this.renderSkillPanel();
              },
            }, `修炼 ${cost.silver}银+${cost.potential}潜`),
      ));
    }
    this.skillPanelEl.append(
      h('div', { class: 'dname' }, `【${cls.sect} · 道法】用银两与潜能点提升法术威力（最高 Lv.${SKILL_MAX_LEVEL}）`),
      rows,
      h('div', { style: 'text-align:right;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => this.toggleSkillPanel() }, '关闭'),
      ),
    );
  }

  // ===== 背包与装备 =====

  private toggleBagPanel(): void {
    if (this.bagPanelEl.style.display !== 'none') {
      this.bagPanelEl.style.display = 'none';
      return;
    }
    this.closePanels();
    this.renderBagPanel();
  }

  private closePanels(): void {
    this.petPanelEl.style.display = 'none';
    this.bagPanelEl.style.display = 'none';
    this.allocPanelEl.style.display = 'none';
    this.skillPanelEl.style.display = 'none';
    this.tavernPanelEl.style.display = 'none';
    this.dialogueEl.style.display = 'none';
    this.mapPanel?.hide();
  }

  private equippedIn(slot: EquipSlot): EquipmentItem | undefined {
    const uid = this.gs.equipped[slot];
    return uid ? this.gs.bag.find((i) => i.uid === uid) : undefined;
  }

  private renderBagPanel(): void {
    this.bagPanelEl.innerHTML = '';
    this.bagPanelEl.style.display = '';
    const b = totalBonus(this.gs);
    const bonusText = (Object.keys(b) as Array<keyof typeof b>)
      .filter((k) => b[k] !== 0)
      .map((k) => `${k === 'mp' ? '法力' : k === 'hp' ? '气血' : STAT_NAMES[k]}+${b[k]}`)
      .join(' ');
    const rows = h('div', { class: 'bag-list' });

    // 已穿三部位
    for (const slot of ['weapon', 'armor', 'accessory'] as EquipSlot[]) {
      const it = this.equippedIn(slot);
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, SLOT_NAMES[slot]),
        h('span', { class: 'bag-item' }, it ? describeItem(it) : '—— 未穿戴 ——'),
        it
          ? h('button', { class: 'btn small', onclick: () => this.unequip(slot) }, '卸下')
          : '',
      ));
    }
    // 出战召唤兽的两个装备位（与人物共用装备池）
    const pet = activePet(this.gs);
    if (pet) {
      rows.append(h('div', { class: 'bag-sep' }));
      const pb = petEquipBonus(this.gs);
      const petBonusText = (Object.keys(pb) as Array<keyof typeof pb>)
        .filter((k) => pb[k] !== 0)
        .map((k) => `${k === 'mp' ? '法力' : k === 'hp' ? '气血' : STAT_NAMES[k]}+${pb[k]}`)
        .join(' ');
      for (const slot of PET_EQUIP_SLOTS) {
        const uid = pet.equipped?.[slot];
        const pit = uid ? this.gs.bag.find((i) => i.uid === uid) : undefined;
        rows.append(h('div', { class: 'bag-row' },
          h('span', { class: 'bag-slot' }, `🐾 ${SLOT_NAMES[slot]}`),
          h('span', { class: 'bag-item' }, pit ? describeItem(pit) : '—— 未穿戴 ——'),
          pit
            ? h('button', { class: 'btn small', onclick: () => this.unequipPet(slot) }, '卸下')
            : '',
        ));
      }
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, '🐾 加成'),
        h('span', { class: 'bag-item', style: 'color:#8a7a5a' }, petBonusText || '—— 无 ——'),
      ));
    }
    rows.append(h('div', { class: 'bag-sep' }));

    // 背包内未被任何人穿戴的装备
    const free = this.gs.bag.filter((i) => !isEquippedAnywhere(this.gs, i.uid));
    if (free.length === 0) {
      rows.append(h('div', { class: 'bag-row' }, h('span', { class: 'bag-item', style: 'color:#a3937a' }, '背包里暂无装备——去野外打怪掉落吧')));
    }
    for (const it of free) {
      rows.append(h('div', { class: 'bag-row' },
        h('span', { class: `bag-item eq-t${it.tier}`, style: hasRareAffix(it) ? 'color:#b8892f' : '' }, describeItem(it)),
        h('button', { class: 'btn small', onclick: () => this.equip(it) }, '装备'),
        PET_EQUIP_SLOTS.includes(it.slot)
          ? h('button', {
              class: 'btn small',
              title: '装备到出战召唤兽（同一件装备不能同时给人物和召唤兽穿戴）',
              onclick: () => this.equipPet(it),
            }, '给宠物')
          : '',
        h('button', {
          class: 'btn small',
          title: `重掷词条（花费 ${REFINE_COST} 银两）；极品有概率掷出 ★稀有词条`,
          onclick: () => this.refine(it),
        }, `炼化 ${REFINE_COST}银`),
        h('button', {
          class: 'btn small',
          title: '出售换银两（已穿戴的装备需先卸下）',
          onclick: () => this.sell(it),
        }, `出售 ${sellValue(it)}银`),
      ));
    }

    this.bagPanelEl.append(
      h('div', { class: 'dname' }, '【乾坤囊 · 法器】加成在下一场战斗生效'),
      h('div', { class: 'bag-row' },
        h('span', { class: 'bag-slot' }, '加成'),
        h('span', { class: 'bag-item' }, bonusText || '—— 无 ——'),
        h('span', { class: 'bag-item', style: 'color:#a3937a' }, `背包 ${this.gs.bag.length}/${BAG_CAP}`),
      ),
      rows,
      h('div', { style: 'text-align:right;margin-top:8px' },
        h('button', { class: 'btn small', onclick: () => this.toggleBagPanel() }, '关闭'),
      ),
    );
  }

  private equip(it: EquipmentItem): void {
    if (isEquippedAnywhere(this.gs, it.uid)) {
      this.toast('这件装备已被召唤兽穿戴，请先卸下');
      return;
    }
    this.gs.equipped[it.slot] = it.uid;
    saveGame(this.gs);
    this.renderBagPanel();
    this.toast(`已装备 ${it.name}（下一场战斗生效）`);
  }

  private equipPet(it: EquipmentItem): void {
    const pet = activePet(this.gs);
    if (!pet) { this.toast('没有出战召唤兽'); return; }
    if (!PET_EQUIP_SLOTS.includes(it.slot)) { this.toast('召唤兽只能穿戴护甲与饰品'); return; }
    if (isEquippedAnywhere(this.gs, it.uid)) { this.toast('这件装备已被穿戴，请先卸下'); return; }
    pet.equipped = { ...(pet.equipped ?? {}), [it.slot]: it.uid };
    saveGame(this.gs);
    this.renderBagPanel();
    this.toast(`已给 ${petBase(pet.defId).name} 装备 ${it.name}（下一场战斗生效）`);
  }

  private unequipPet(slot: EquipSlot): void {
    const pet = activePet(this.gs);
    if (!pet?.equipped) return;
    delete pet.equipped[slot];
    saveGame(this.gs);
    this.renderBagPanel();
  }

  private unequip(slot: EquipSlot): void {
    delete this.gs.equipped[slot];
    saveGame(this.gs);
    this.renderBagPanel();
  }

  /** 出售装备换银两（已穿戴的被 world.sellEquipment 拒绝并提示） */
  private sell(it: EquipmentItem): void {
    const r = sellEquipment(this.gs, it.uid);
    if (!r.ok) { this.toast(r.reason ?? '无法出售'); this.renderBagPanel(); return; }
    this.renderBagPanel();
    this.toast(`已出售 ${it.name}，获得银两 ${r.silver}`);
  }

  private refine(it: EquipmentItem): void {
    if (this.gs.silver < REFINE_COST) {
      this.toast(`银两不足（需要 ${REFINE_COST}）`);
      return;
    }
    this.gs.silver -= REFINE_COST;
    const desc = rerollAffixes(it);
    saveGame(this.gs);
    this.renderBagPanel();
    this.refreshHud();
    this.toast(`炼化完成：${desc}`);
  }

  // ===== HUD =====

  private refreshHud(): void {
    this.mapNameEl.textContent = this.map.name;
    this.levelEl.textContent = `⭐ Lv.${this.gs.level}（${this.gs.exp}/${expNeeded(this.gs.level)}）`;
    this.silverEl.textContent = `💰 银两 ${this.gs.silver}`;
    this.invEl.textContent = `🧪 金疮药 ×${this.gs.inv.heal} ｜ 凝气丹 ×${this.gs.inv.mana} ｜ 洗点丹 ×${this.gs.inv.respec ?? 0}`;
    const pet = activePet(this.gs);
    const petName = pet ? petBase(pet.defId).name : '？';
    this.petEl.textContent = `${pet ? `🐾 出战：${petName} Lv.${pet.level}（${this.gs.petInstances.length}只）` : '🐾 无宠物'} ｜ 👥 同伴 ${this.gs.companions.length}/${COMPANION_CAP}`;
    this.allocBtn.textContent = this.gs.potential > 0 ? `✨ 淬灵(${this.gs.potential})` : '✨ 淬灵';
    this.allocBtn.classList.toggle('auto-on', this.gs.potential > 0);
    const q = activeQuest(this.gs);
    if (!q) {
      this.questEl.textContent = this.gs.questStep === 0 ? '📜 任务：往西岐城寻姜子牙' : '📜 任务：全部完成 🎉';
    } else if (questReady(this.gs)) {
      this.questEl.textContent = `📜 ${q.name}：可交付！`;
    } else {
      this.questEl.textContent = `📜 ${q.name}：${q.targets.label} ${this.gs.questKills}/${q.targets.need}`;
    }
  }

  private toast(text: string): void {
    const t = h('div', { class: 'toast' }, text);
    document.body.append(t);
    setTimeout(() => t.remove(), 2600);
  }

  private backToSetup(): void {
    this.teardownWorldUi();
    const pos = this.renderer?.getPlayerPos();
    if (pos) {
      this.gs.px = pos.x;
      this.gs.py = pos.y;
    }
    saveGame(this.gs);
    this.renderer?.destroy();
    this.hooks.onExitToSetup();
  }

  // ===== 对话 =====

  private openDialogue(): void {
    if (autoPlayEnabled) {
      this.performAutoQuest();
      this.scheduleAutoStep();
      return;
    }
    this.closePanels();
    if (this.map.id === 'difu') {
      this.renderMengpo();
      return;
    }
    const lore = MAP_NPC_LORE[this.map.id];
    if (lore) {
      this.renderMapNpc(lore);
      return;
    }
    this.renderQuestBoard(false);
  }

  /** 陈塘关 / 玉虚宫：地图 NPC 专属剧情对话 */
  private renderMapNpc(lore: { title: string; text: string; btn: string }): void {
    this.dialogueEl.innerHTML = '';
    this.dialogueEl.style.display = '';
    this.dialogueEl.append(
      h('div', { class: 'quest-body' },
        h('div', { class: 'quest-title' }, lore.title),
        h('div', { class: 'quest-text' }, lore.text),
      ),
      h('div', { class: 'cmd-row' },
        h('button', { class: 'btn small', onclick: () => this.closeDialogue() }, lore.btn),
      ),
    );
  }

  /** 朝歌鹿台 · 妲己：按剧情阶段变化的对话（不参与悬赏链） */
  private renderMengpo(): void {
    const q = activeQuest(this.gs);
    const allDone = this.gs.questStep > QUESTS.length;
    let text: string;
    if (allDone) {
      text = '妲己残魂渐渐淡去：「成汤气数已尽，我不过是天数里的一枚棋子……罢了，封神榜上再会。鹿台的火，好冷……」';
    } else if (q?.id === 'q8' && questReady(this.gs)) {
      text = '「好狠的道行……千年修行，竟散于鹿台之火……」九尾狐妖的身影在妖火中淡去。回西岐城向姜子牙复命吧！';
    } else if (q?.id === 'q8') {
      text = '妲己凭栏浅笑：「西岐来的小东西，也敢上鹿台？大王的新酒正缺一味魂魄——你来得正好。」击败鹿台深处的九尾狐妖真身！';
    } else {
      text = '妲己浅酌一杯酒：「大王在鹿台等着新鲜魂魄呢……你既阳寿未尽，便沿黄泉道往南还阳回西岐城；往北过奈何桥，又是黄泉了。」';
    }
    this.dialogueEl.innerHTML = '';
    this.dialogueEl.style.display = '';
    this.dialogueEl.append(
      h('div', { class: 'quest-body' },
        h('div', { class: 'quest-title' }, '朝歌 · 鹿台'),
        h('div', { class: 'quest-text' }, text),
      ),
      h('div', { class: 'cmd-row' },
        h('button', { class: 'btn small', onclick: () => this.closeDialogue() }, '退下'),
      ),
    );
  }

  /** HUD「📜 悬赏」：只读查看榜单，接取/交付仍需在西岐城找姜子牙 */
  private openQuestBoard(): void {
    this.closePanels();
    this.renderQuestBoard(true);
  }

  private renderQuestBoard(readonlyBoard: boolean): void {
    const d = dialogueFor(this.gs);
    this.dialogueEl.innerHTML = '';
    this.dialogueEl.style.display = '';

    const detail = h('div', { class: 'quest-body' });
    detail.append(h('div', { class: 'quest-head' },
      h('img', { class: 'quest-seal', src: artUrl(ICON_ART.bambooScroll), alt: '' }),
      h('div', {},
        h('div', { class: 'quest-title' }, '西岐司礼府 · 悬赏榜'),
        h('div', { class: 'quest-npc' }, `司礼：${d.name}`),
      ),
    ));

    const q = activeQuest(this.gs);
    if (q) {
      const pct = Math.min(100, Math.round((this.gs.questKills / q.targets.need) * 100));
      const reward = [
        q.rewardItems.heal ? `金疮药 ×${q.rewardItems.heal}` : '',
        q.rewardItems.mana ? `凝气丹 ×${q.rewardItems.mana}` : '',
        q.rewardItems.respec ? `洗点丹 ×${q.rewardItems.respec}` : '',
      ].filter(Boolean).join('　｜　');
      detail.append(h('div', { class: 'quest-card' },
        h('div', { class: 'quest-name' }, `「${q.name}」${questReady(this.gs) ? ' · 已达成' : ''}`),
        h('div', { class: 'quest-desc' }, q.desc),
        h('div', { class: 'quest-progress' }, `${q.targets.label}　${this.gs.questKills}/${q.targets.need}`),
        h('div', { class: 'quest-bar' }, h('div', { class: 'quest-bar-fill', style: `width:${pct}%` })),
        h('div', { class: 'quest-reward' }, `赏银 ${q.rewardSilver}　｜　${reward}`),
      ));
    }
    detail.append(h('div', { class: 'quest-text' }, d.text));

    const btns = h('div', { class: 'cmd-row' });
    if (readonlyBoard) {
      btns.append(h('button', { class: 'btn small', onclick: () => this.closeDialogue() }, '合上榜单'));
    } else {
      for (const a of d.actions) {
        btns.append(h('button', {
          class: a.kind === 'claim' ? 'btn primary' : 'btn',
          onclick: () => {
            if (a.kind === 'accept') {
              acceptQuest(this.gs);
              this.toast(`接受任务：${QUESTS[0].name}`);
            } else if (a.kind === 'claim') {
              const r = claimQuest(this.gs);
              this.toast(`领取赏银 ${r.silver}，任务链推进！`);
            }
            this.refreshHud();
            this.closeDialogue();
          },
        }, a.label));
      }
    }
    this.dialogueEl.append(detail, btns);
  }

  private closeDialogue(): void {
    this.dialogueEl.style.display = 'none';
  }

  // ===== 战斗衔接 =====

  private async onEncounter(group: string[], groupKey: string): Promise<void> {
    this.clearAutoStep();
    this.teardownWorldUi();
    await this.fade(true);
    const pos = this.renderer!.getPlayerPos();
    this.gs.px = pos.x;
    this.gs.py = pos.y;
    registerBattleInventory(groupKey, this.gs.inv);
    this.renderer!.destroy();
    this.renderer = null;

    const opts: BattleOptions = {
      encounterId: 'custom',
      enemyIds: group,
      encounterName: group.map((id) => MONSTERS[id]?.name ?? id).join('、') + ' 袭击',
      classId: this.gs.classId,
      playerName: this.gs.playerName,
      seed: Math.floor(Math.random() * 1e9),
      sceneId: this.map.scene,
      startItems: { ...this.gs.inv },
      playerBonus: totalBonus(this.gs),
      petBonus: petEquipBonus(this.gs),
      skillLevels: { ...this.gs.skillLevels },
      petUnit: this.petSpec() ?? undefined,
      companions: this.gs.companions.map((c) => companionSpec(c)),
    };
    const bHooks: BattleHooks = {
      autoBattle: autoPlayEnabled,
      onAutoOff: () => { if (autoPlayEnabled) this.stopAuto('已切回手动指挥'); },
      finish: (info) => {
        const defeated = info.winner === 'enemy';
        if (defeated && autoPlayEnabled) this.stopAuto('战斗败北');
        const summary = settleBattle(
          this.gs,
          { winner: info.winner, enemyIds: group, itemsUsed: info.itemsUsed, caught: info.caught },
          groupKey,
        );
        if (defeated) {
          // 战败重生：地府开放时魂魄传送孟婆身旁（原还阳链路）；
          // 打样期地府隐藏 → 回主城西岐落在姜子牙身旁，文案同步
          if (isMapActive('difu')) {
            const mengpo = WORLD_MAPS.difu.npc;
            this.gs.mapId = 'difu';
            this.gs.px = mengpo ? mengpo.x - 64 : 4096;
            this.gs.py = mengpo ? mengpo.y + 32 : 2064;
            saveGame(this.gs);
            summary.lines.push('你力竭倒下——魂魄被引至地府忘川，孟婆就在身旁。');
          } else {
            const jzy = WORLD_MAPS.taoyuan.npc;
            this.gs.mapId = 'taoyuan';
            this.gs.px = jzy ? jzy.x : 4096;
            this.gs.py = jzy ? jzy.y + 64 : 2100;
            saveGame(this.gs);
            summary.lines.push('你力竭倒下——被同门救回西岐城，姜子牙就在身旁。');
          }
        }
        return { lines: summary.lines };
      },
    };
    await BattleScreen.create(
      this.root,
      opts,
      () => { void this.returnFromBattle(); },
      bHooks,
    );
    await this.fade(false);
  }

  /** 战斗结束回地图：战败时先淡出，再在孟婆旁重生 */
  private async returnFromBattle(): Promise<void> {
    const reviving = this.gs.mapId === 'difu';
    if (reviving) await this.fade(true);
    await WorldScreen.create(this.root, this.gs, this.hooks);
    if (reviving) {
      this.toast('魂归地府：在孟婆身旁苏醒，气血已复');
      await this.fade(false);
    }
  }

  // ===== 切图 =====

  /** 舆图点图跳转：寻路到本图土行孙身旁，抵达后自动遁地前往目标图。
   *  已在土行孙身边时直接跳转；中途点击别处改道则 pending 自然作废（抵达判定要求仍在走向土行孙）。 */
  private teleportViaNpc(mapId: string): void {
    const target = WORLD_MAPS[mapId];
    const t = this.map.teleporter;
    if (!target || target.hidden || !t || mapId === this.map.id) return;
    const pos = this.renderer?.getPlayerPos();
    if (pos && Math.hypot(pos.x - t.x, pos.y - t.y) < 90) {
      void this.teleportTo(mapId);
      return;
    }
    this.pendingTeleport = mapId;
    this.renderer?.moveTo(t.x, t.y);
    this.toast(`寻路至土行孙，抵达后遁地前往「${target.name}」`);
  }

  /** 走到传送 NPC 触发圈：有舆图点图跳转请求且确是走向土行孙 → 直接遁地；否则打开传送菜单 */
  private onTeleporterTouch(): void {
    const target = this.pendingTeleport;
    this.pendingTeleport = null;
    if (target && target !== this.map.id && WORLD_MAPS[target]
        && this.map.teleporter && this.renderer?.headingTo(this.map.teleporter)) {
      void this.teleportTo(target);
      return;
    }
    this.openTeleportMenu();
  }

  /** 土行孙传送菜单：靠近传送 NPC 弹出，点选舆图直接遁地前往 */
  private openTeleportMenu(): void {
    this.closePanels();
    this.dialogueEl.innerHTML = '';
    this.dialogueEl.style.display = '';
    const panel = h('div', { class: 'quest-body' },
      h('div', { class: 'quest-title' }, '🜁 土行孙 · 遁地术'),
      h('div', { class: 'quest-text' }, '「地下四通八达，客官要去哪座山头？说个地名，俺老孙背你钻过去便是。」'),
    );
    const grid = h('div', { style: 'display:flex;flex-wrap:wrap;gap:6px;margin:10px 0' });
    for (const m of Object.values(WORLD_MAPS)) {
      if (m.id === this.map.id || m.hidden) continue;
      grid.append(h('button', {
        class: 'btn small',
        onclick: () => void this.teleportTo(m.id),
      }, m.name));
    }
    panel.append(grid);
    this.dialogueEl.append(
      panel,
      h('div', { class: 'cmd-row' },
        h('button', { class: 'btn small', onclick: () => this.closeDialogue() }, '先不走'),
      ),
    );
  }

  /** 直达传送：与 travel 同一套淡入淡出重建流程，落点为该图土行孙身旁（等距图会吸附到可走格） */
  private async teleportTo(mapId: string): Promise<void> {
    const target = WORLD_MAPS[mapId];
    if (!target || target.hidden || mapId === this.map.id) return;
    this.clearAutoStep();
    this.closeDialogue();
    this.teardownWorldUi();
    await this.fade(true);
    this.gs.mapId = mapId;
    const t = target.teleporter;
    if (t) { this.gs.px = t.x; this.gs.py = t.y; }
    this.gs.killedGroups = {};
    saveGame(this.gs);
    this.renderer?.destroy();
    this.renderer = null;
    await WorldScreen.create(this.root, this.gs, this.hooks);
    this.toast(`土行孙遁地 · 来到 ${target.name}`);
    await this.fade(false);
  }

  private async travel(exit: MapExit): Promise<void> {
    this.clearAutoStep();
    this.teardownWorldUi();
    await this.fade(true);
    this.gs.mapId = exit.to;
    this.gs.px = exit.toX;
    this.gs.py = exit.toY;
    this.gs.killedGroups = {};
    saveGame(this.gs);
    this.renderer?.destroy();
    this.renderer = null;
    await WorldScreen.create(this.root, this.gs, this.hooks);
    this.toast(`来到 ${WORLD_MAPS[exit.to].name}`);
    await this.fade(false);
  }

  private async fade(on: boolean): Promise<void> {
    let el = document.querySelector('.fade-layer') as HTMLElement | null;
    if (!el) {
      el = h('div', { class: 'fade-layer' });
      document.body.append(el);
    }
    el.classList.toggle('on', on);
    await new Promise((r) => setTimeout(r, 380));
  }

  // ===== 调试（DEV） =====
  getState(): GameState {
    return this.gs;
  }

  playerPos(): { x: number; y: number } | null {
    return this.renderer?.getPlayerPos() ?? null;
  }

  debugInfo(): unknown {
    return this.renderer?.debugInfo() ?? null;
  }

  debugMoveTo(x: number, y: number): void {
    this.renderer?.debugMoveTo(x, y);
  }

  debugTeleport(x: number, y: number): void {
    this.renderer?.debugTeleport(x, y);
  }
}
