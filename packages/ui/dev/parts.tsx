import { Clock, Copy, Folder, Magnet, Plus, Scissors, Search } from "lucide-react";
import { useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import "../src/theme/tokens.css";
import { createI18n } from "../src/i18n/i18n.ts";
import { AiMark, AiNew } from "../src/parts/AiMark.tsx";
import { Button, IconButton, type ButtonKind } from "../src/parts/Button.tsx";
import { Chip, type ClipKind } from "../src/parts/Chip.tsx";
import { Dialog } from "../src/parts/Dialog.tsx";
import { Empty } from "../src/parts/Empty.tsx";
import { Menu, PopupMenu, type MenuItem } from "../src/parts/Menu.tsx";
import { plainScale } from "../src/parts/number-entry.ts";
import { NumberField } from "../src/parts/NumberField.tsx";
import { Progress } from "../src/parts/Progress.tsx";
import { Section } from "../src/parts/Section.tsx";
import { Segmented } from "../src/parts/Segmented.tsx";
import { Select } from "../src/parts/Select.tsx";
import { Signal } from "../src/parts/Signal.tsx";
import { Slider } from "../src/parts/Slider.tsx";
import { Checkbox, Switch } from "../src/parts/Switch.tsx";
import { Tabs } from "../src/parts/Tabs.tsx";
import { TextField } from "../src/parts/TextField.tsx";
import styles from "./parts.module.css";

/*
 * Every part of `src/parts` in each of its states, for looking at them side by side and for the
 * browser tests: `/parts.html?theme=light&size=large`. A state of the pointer or the keyboard cannot
 * be asked for in a page: `data-force` says which one a screenshot forces on what is in there.
 */

const { searchParams } = new URL(location.href);
document.documentElement.dataset["theme"] = searchParams.get("theme") ?? "dark";
document.documentElement.dataset["fontSize"] = searchParams.get("size") ?? "normal";

const STATES = ["平时", "悬停", "按下", "选中", "禁用", "焦点"] as const;
const FORCED: Readonly<Record<string, string>> = {
  悬停: "hover",
  按下: "hover active",
  焦点: "focus-visible focus",
};

function States(props: {
  readonly name: string;
  readonly skip?: string;
  readonly children: (state: { on: boolean; off: boolean }) => ReactNode;
}) {
  return (
    <>
      <small>{props.name}</small>
      {STATES.map((state) => (
        <span key={state} data-force={FORCED[state]}>
          {!props.skip?.includes(state) &&
            props.children({ on: state === "选中", off: state === "禁用" })}
        </span>
      ))}
    </>
  );
}

const nothing = () => undefined;
const PERCENT = plainScale({ unit: "%", digits: 0, min: 0, max: 400 });
const PIXELS = plainScale({});
const BLEND = [
  { id: "normal", label: "正常" },
  { id: "multiply", label: "正片叠底" },
  { id: "screen", label: "滤色" },
  { id: "overlay", label: "叠加", disabled: true },
] as const;
const FITS = [
  { id: "fill", label: "铺满" },
  { id: "fit", label: "完整" },
  { id: "stretch", label: "拉伸" },
] as const;
const KINDS: readonly (readonly [ButtonKind, string, string])[] = [
  ["ai", "开工", "发送"],
  ["primary", "主", "保存"],
  ["secondary", "次", "取消"],
  ["bare", "无框", "详情"],
  ["danger", "危险", "删除"],
];
const CLIPS: readonly (readonly [ClipKind, string])[] = [
  ["video", "视频"],
  ["scene", "场景"],
  ["image", "图片"],
  ["text", "文字"],
  ["voice", "配音"],
  ["music", "音乐"],
  ["sfx", "音效"],
];
const ITEMS: readonly (readonly MenuItem[])[] = [
  [
    { id: "cut", label: "在播放头切开", shortcut: "Ctrl+B", run: nothing },
    { id: "copy", label: "复制", shortcut: "Ctrl+C", run: nothing },
    { id: "paste", label: "粘贴属性", shortcut: "Ctrl+Alt+V", disabled: true, run: nothing },
  ],
  [
    {
      id: "color",
      label: "改底色",
      run: nothing,
      items: [
        [
          { id: "blue", label: "夜里的蓝", run: nothing },
          { id: "red", label: "傍晚的红", run: nothing },
        ],
      ],
    },
    { id: "link", label: "音画连着动", checked: true, run: nothing },
  ],
  [{ id: "remove", label: "删掉并合拢", shortcut: "Shift+Del", danger: true, run: nothing }],
];

function Controls() {
  const [fit, setFit] = useState<(typeof FITS)[number]["id"]>("fill");
  const [tab, setTab] = useState<"timeline" | "keys" | "mixer">("timeline");
  const [blend, setBlend] = useState<(typeof BLEND)[number]["id"]>("multiply");
  const [text, setText] = useState("海边日落");
  const [on, setOn] = useState(true);
  const [ticked, setTicked] = useState(true);
  return (
    <section>
      <div className={styles.states}>
        <small />
        {STATES.map((state) => (
          <small key={state}>{state}</small>
        ))}
        {KINDS.map(([kind, name, words]) => (
          <States key={kind} name={name} skip="选中">
            {({ off }) => (
              <Button kind={kind} disabled={off}>
                {words}
              </Button>
            )}
          </States>
        ))}
        <States name="图标">
          {({ on: pressed, off }) => (
            <IconButton label="吸附" pressed={pressed} disabled={off}>
              <Magnet size={16} aria-hidden />
            </IconButton>
          )}
        </States>
        <States name="输入" skip="按下选中">
          {({ off }) => <TextField label="标题" value="标题" onChange={nothing} disabled={off} />}
        </States>
        <States name="数字" skip="按下选中">
          {({ off }) => (
            <NumberField
              label="缩放"
              scale={PERCENT}
              value={112}
              onCommit={nothing}
              disabled={off}
            />
          )}
        </States>
        <States name="下拉" skip="按下选中">
          {({ off }) => (
            <Select
              label="混合"
              value="normal"
              options={BLEND}
              onChange={nothing}
              disabled={off}
              size="small"
            />
          )}
        </States>
        <States name="滑杆" skip="选中">
          {({ off }) => (
            <Slider label="强度" min={0} max={1} value={0.4} onCommit={nothing} disabled={off} />
          )}
        </States>
        <States name="开关" skip="按下">
          {({ on: checked, off }) => (
            <Switch label="吸附" checked={checked} onChange={nothing} disabled={off} />
          )}
        </States>
        <States name="勾选" skip="按下">
          {({ on: checked, off }) => (
            <Checkbox checked={checked} onChange={nothing} disabled={off}>
              循环
            </Checkbox>
          )}
        </States>
      </div>
      <h2>能操作的</h2>
      <div className={styles.stack}>
        <div className={styles.row}>
          <Tabs
            label="面板"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "timeline", label: "时间轴" },
              { id: "keys", label: "关键帧", note: 3 },
              { id: "mixer", label: "混音" },
            ]}
          />
          <Segmented label="铺法" value={fit} options={FITS} onChange={setFit} />
        </div>
        <div className={styles.row}>
          <Select label="混合模式" value={blend} options={BLEND} onChange={setBlend} />
          <Switch label="开着" checked={on} onChange={setOn} />
          <Checkbox checked={ticked} onChange={setTicked}>
            下次不再问
          </Checkbox>
          <Checkbox checked="mixed" onChange={nothing}>
            有的是
          </Checkbox>
        </div>
        <Numbers />
        <div className={styles.row}>
          <TextField
            label="搜索"
            type="search"
            placeholder="搜素材"
            icon={<Search size={14} aria-hidden />}
            value={text}
            onChange={setText}
            clearable
          />
          <TextField label="名字" value="a/b" onChange={nothing} problem="名字里不能有 /" />
        </div>
        <div className={styles.row}>
          <Button size="small">小</Button>
          <Button icon={<Plus size={14} aria-hidden />}>带图标</Button>
          <Button size="large" kind="primary">
            大
          </Button>
          <Button pressed>按住的</Button>
          <Button aria-disabled>为什么不行写在气泡里</Button>
        </div>
      </div>
      <h2>字号和数字</h2>
      <div className={styles.words}>
        <span style={{ font: "var(--aq-font-22) var(--aq-font-num)" }}>01:06:12</span>
        {["22", "18", "15", "13", "12", "11"].map((size) => (
          <span key={size} style={{ fontSize: `var(--aq-font-${size})` }}>
            散射 {size}
          </span>
        ))}
      </div>
    </section>
  );
}

function Numbers() {
  const [scale, setScale] = useState(100);
  const [x, setX] = useState(640);
  const [volume, setVolume] = useState(0);
  const [preview, setPreview] = useState<number>();
  const [steps, setSteps] = useState(0);
  const write = (set: (value: number) => void) => (value: number) => {
    setPreview(undefined);
    set(value);
    setSteps((count) => count + 1);
  };
  return (
    <>
      <div className={styles.row}>
        <NumberField label="横向" name="X" scale={PIXELS} value={x} onCommit={write(setX)} />
        <NumberField
          label="纵向"
          name="Y"
          scale={PIXELS}
          value={undefined}
          placeholder="混合"
          onCommit={nothing}
        />
        <NumberField
          label="大小"
          scale={PERCENT}
          value={scale}
          slider={{ from: 0, to: 200, home: 100 }}
          onPreview={setPreview}
          onCommit={write(setScale)}
          onCancel={() => setPreview(undefined)}
        />
      </div>
      <div className={styles.row}>
        <Slider
          label="声像"
          min={-1}
          max={1}
          value={volume}
          home={0}
          origin={0}
          onPreview={setPreview}
          onCommit={write(setVolume)}
          onCancel={() => setPreview(undefined)}
        />
        <output data-testid="numbers">
          {`正在 ${preview === undefined ? "无" : preview.toFixed(2)}，改了 ${steps} 步`}
        </output>
      </div>
    </>
  );
}

function Overlays() {
  const [asked, setAsked] = useState(false);
  const [at, setAt] = useState<{ x: number; y: number }>();
  const [open, setOpen] = useState([true, false]);
  const [dropped, setDropped] = useState(false);
  return (
    <section>
      <h2>菜单、对话框和提示</h2>
      <div className={styles.row}>
        <Menu label="编辑" groups={() => ITEMS} />
        <Button onClick={(event) => setAt({ x: event.clientX, y: event.clientY })}>右键菜单</Button>
        <Button onClick={() => setAsked(true)}>对话框</Button>
        <IconButton label="切开" shortcut="B" usage="在播放头的位置分成两段。">
          <Scissors size={16} aria-hidden />
        </IconButton>
      </div>
      {at && (
        <PopupMenu label="片段" groups={ITEMS} x={at.x} y={at.y} onClose={() => setAt(undefined)} />
      )}
      {asked && (
        <Dialog
          title="删掉“潮水听谁的”？"
          onDismiss={() => setAsked(false)}
          buttons={
            <>
              <Button onClick={() => setAsked(false)}>留着</Button>
              <Button kind="danger" onClick={() => setAsked(false)}>
                删掉
              </Button>
            </>
          }
        >
          <p>文件夹里的 14 个素材也会一起删掉，删了找不回来。</p>
        </Dialog>
      )}
      <h2>标记</h2>
      <div className={styles.row}>
        <Chip clip="scene" onClick={nothing}>
          空气分子散射蓝光
        </Chip>
        <Chip icon={<Clock size={12} aria-hidden />} numeric onRemove={nothing}>
          00:38:12
        </Chip>
        <Chip icon={<Folder size={12} aria-hidden />}>海边日落.mp4</Chip>
        <Chip clip="video" gone>
          删掉的片段
        </Chip>
        <AiNew label="AI 改过，还没看" />
      </div>
      <h2>折叠的组</h2>
      <Section
        title="变换"
        open={open[0] === true}
        onToggle={(next, all) => setOpen([next, all ? next : open[1] === true])}
        actions={
          <IconButton label="复制" size="small">
            <Copy size={13} aria-hidden />
          </IconButton>
        }
      >
        位置、大小、旋转
      </Section>
      <Section
        title="效果"
        note="2"
        open={open[1] === true}
        onToggle={(next, all) => setOpen([all ? next : open[0] === true, next])}
      >
        模糊、暗角
      </Section>
      <h2>空的面板</h2>
      <div className={styles.panel}>
        <Empty
          icon={<Plus size={16} />}
          actions={
            <>
              <Button onClick={() => setDropped(!dropped)}>导入文件</Button>
              <Button kind="bare">录一段配音</Button>
            </>
          }
        >
          把视频、图片、声音拖进来
        </Empty>
      </div>
    </section>
  );
}

function Signals() {
  return (
    <section>
      <h2>信号线</h2>
      <div className={styles.lines}>
        正在做
        <Signal state="working" at={0.62} />
        等你
        <Signal state="waiting" at={0.62} />
        断了
        <Signal state="failed" at={0.62} />
        闲着
        <Signal state="idle" />
        不知道
        <Signal state="working" />
        刚开始
        <Signal state="working" at={0.06} />
      </div>
      <h2>进度</h2>
      <div className={styles.stack}>
        <Progress label="正在导出" value={0.62} amount="62%" />
        <Progress label="AI 正在改" value={0.3} tone="ai" amount="30%" />
        <Progress label="正在读" value={undefined} />
      </div>
      <h2>AI 在画面上</h2>
      <div className={styles.picture}>
        <span className={styles.place}>
          <AiMark at={0.62}>散射强度 0.45 → 0.72</AiMark>
        </span>
      </div>
      <h2>片段的颜色</h2>
      <div className={styles.colors}>
        {CLIPS.map(([kind, name]) => (
          <span
            key={kind}
            style={{
              color:
                kind === "text" ? "var(--aq-on-clip-text, var(--aq-on-clip))" : "var(--aq-on-clip)",
              background: `var(--aq-clip-${kind}-bed)`,
            }}
          >
            <b style={{ background: `var(--aq-clip-${kind})` }}>{name}</b>
            <b>
              <i
                style={{
                  display: "block",
                  height: 12,
                  background: `var(--aq-clip-${kind}-ink)`,
                }}
              />
            </b>
          </span>
        ))}
      </div>
    </section>
  );
}

const root = document.querySelector<HTMLElement>("#root");
if (root)
  createRoot(root).render(
    <I18nextProvider i18n={await createI18n()}>
      <main className={styles.page}>
        <Controls />
        <Overlays />
        <Signals />
      </main>
    </I18nextProvider>,
  );
