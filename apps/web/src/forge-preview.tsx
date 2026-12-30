import { useState } from "react";
import "./forge-preview.css";

const icons = {
  chat: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 3V6a2 2 0 0 1 2-2Z",
  forge: "M2 5h20v4h-3c-1 4-5 3-5 6l4 3v1H6v-1l4-3c0-4-6-2-8-10Z M2 5h20",
  folder: "M3 5h7l2 2h9v12H3Z",
  add: "M12 5v14M5 12h14",
  close: "m6 6 12 12M6 18 18 6",
  preview: "M2 4h20v16H2z M15 4v16",
  phone: "M6 2h12v20H6z M11 19h2",
  desktop: "M2 4h20v13H2z M12 17v3 M8 20h8",
  copy: "M8 8h12v13H8z M4 16V3h11",
  save: "M6 3h12v18l-6-5-6 5z",
  map: "m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3z M9 3v15M15 6v15",
  explore: "m2 19 7-14 4 8 3-5 6 11z M7 9l2 2 2-2",
  send: "M4 12h16m-7-7 7 7-7 7",
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}

// A self-contained visual specimen, never a live site or user-supplied HTML.
function Lake() {
  return (
    <svg viewBox="0 0 320 204" className="forge-lake" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="f-sky" x2="0" y2="1">
          <stop stopColor="#699db1" />
          <stop offset=".55" stopColor="#ffdbac" />
          <stop offset="1" stopColor="#f2ac89" />
        </linearGradient>
        <linearGradient id="f-water" x2=".2" y2="1">
          <stop stopColor="#85b9ad" />
          <stop offset="1" stopColor="#184555" />
        </linearGradient>
        <path id="f-fir" d="M0 0 -4 11 -2 10 -7 19 -4 18 -9 27 -6 26 -11 35H11L6 26 9 27 4 18 7 19 2 10 4 11Z" />
      </defs>
      <rect width="320" height="204" fill="url(#f-sky)" />
      <circle cx="209" cy="67" r="31" fill="#fff2c5" />
      <path d="M0 73 61 42 126 80 163 63 199 79 272 33 320 72V142H0Z" fill="#958789" />
      <path d="M0 85 51 69 79 42 94 46 122 16 158 57 175 47 222 92 262 69 320 83V138H0Z" fill="#465566" />
      <path d="m122 16 36 41 17-10 47 45-49-27-6 12-45-38-20 21z" fill="#ee996f" />
      <path d="m80 42 14 4 28-30-9 24-20 16 4-9-17 5-29 17zm42-26 36 41-23-17-12-15-6 10z" fill="#fff3df" />
      <path d="M0 57 49 82 91 89 157 115 201 114 261 84 320 66V140H0Z" fill="#215654" />
      <rect y="124" width="320" height="80" fill="url(#f-water)" />
      <path d="m0 124 127 1-65 13 45 11-107 3zm320 0-110 1 58 18-31 12 83-1Z" fill="#214a4c" />
      <path d="M108 135h99m-80 5h111m-95 11h50m-92 11h103m-52 14h21" stroke="#e0dad0" opacity=".55" />
      <path d="M0 149 61 155 114 192 159 204H0Zm320 1-44 23-22 19-46 12h112Z" fill="#0c302f" />
      {Array.from({ length: 40 }, (_, i) => {
        const n = i % 20;
        const size = (20 - n) * (0.07 + 0.06 * Math.sin(n * 8)) + 0.28;
        return (
          <use
            key={i}
            href="#f-fir"
            fill={n % 2 ? "#0e3934" : "#102f2e"}
            transform={
              "translate(" +
              (i < 20 ? n * 6 : 320 - n * 6) +
              " " +
              (133 - n * 0.45 - size * 35) +
              ") scale(" +
              size +
              ")"
            }
          />
        );
      })}
      {[
        [-3, 27, 5],
        [30, 69, 3.1],
        [52, 115, 2],
        [311, 37, 4.5],
        [285, 102, 2.5],
      ].map(([x, y, s], i) => (
        <use key={i} href="#f-fir" fill="#0c302f" transform={"translate(" + x + " " + y + ") scale(" + s + ")"} />
      ))}
    </svg>
  );
}

export function Preview({
  zh,
  changes,
  setChanges,
}: {
  zh: boolean;
  changes: boolean;
  setChanges: (value: boolean) => void;
}) {
  const [desktop, setDesktop] = useState(false);
  const [after, setAfter] = useState(true);
  return (
    <div className="forge-preview">
      <div className="forge-tabs">
        <button aria-pressed={!changes} onClick={() => setChanges(false)}>
          {zh ? "预览" : "Preview"}
        </button>
        <button aria-pressed={changes} onClick={() => setChanges(true)}>
          {zh ? "改动" : "Changes"}
        </button>
      </div>
      {changes ? (
        <div className="forge-diff">
          <strong>{zh ? "示例改动" : "Example Changes"}</strong>
          <p>
            {zh
              ? "增大导航热区，增加文字标签。仅作示意，没有改动文件。"
              : "Bigger touch targets and visible labels. Illustration only. No files changed."}
          </p>
          <code>navigation.css</code>
          <pre>
            − min-height: 32px;
            <br />+ min-height: 56px;
          </pre>
          <code>BottomNav.tsx</code>
          <pre>+ &lt;span&gt;{"{label}"}&lt;/span&gt;</pre>
          <button
            onClick={() => {
              setAfter(true);
              setChanges(false);
            }}
          >
            {zh ? "查看效果" : "View Preview"}
          </button>
        </div>
      ) : (
        <>
          <div className="forge-devices">
            <button onClick={() => setDesktop(false)} aria-pressed={!desktop} aria-label={zh ? "手机" : "Mobile"}>
              <Icon name="phone" />
            </button>
            <button onClick={() => setDesktop(true)} aria-pressed={desktop} aria-label={zh ? "电脑" : "Desktop"}>
              <Icon name="desktop" />
            </button>
            <span>{zh ? "设计示例" : "Sample Design"}</span>
          </div>
          <div className="forge-specimen">
            <div className={"forge-trails" + (desktop ? " wide" : "")}>
              <div className="forge-trail-heading">
                <strong>Summit</strong>
                <Icon name="save" />
              </div>
              <h3>{zh ? "探索步道" : "Explore Trails"}</h3>
              <Lake />
              <div className="forge-trail-heading">
                <strong>{zh ? "湖畔小径" : "Lake Trail"}</strong>
                <small>{zh ? "轻松" : "Easy"}</small>
              </div>
              <span>4.2 km</span>
              <div className={"forge-trail-nav" + (after ? " changed" : "")}>
                {(["explore", "map", "save"] as const).map((name, i) => (
                  <span key={name}>
                    <Icon name={name} />
                    {after && (zh ? ["探索", "地图", "收藏"] : ["Explore", "Map", "Saved"])[i]}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="forge-compare">
            <button aria-pressed={!after} onClick={() => setAfter(false)}>
              {zh ? "调整前" : "Before"}
            </button>
            <button aria-pressed={after} onClick={() => setAfter(true)}>
              {zh ? "调整后" : "After"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
