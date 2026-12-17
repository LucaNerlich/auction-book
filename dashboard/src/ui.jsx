import { createContext, useContext } from "react";
import { confidenceVariant, raidSignalVariant } from "./format.js";

export const ThemeContext = createContext("dark");
export function useTheme() {
  return useContext(ThemeContext);
}

export function Metrics({ pairs }) {
  return (
    <dl className="metrics">
      {pairs.map(([label, value]) => (
        <div className="metric" key={label}>
          <dt>{label}</dt>
          <dd>{value == null ? "n/a" : String(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Pulse({ pairs }) {
  return (
    <dl className="pulse">
      {pairs.map(([label, value]) => (
        <div className="pulse-item" key={label}>
          <dt>{label}</dt>
          <dd>{value == null ? "n/a" : String(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Pill({ children, tone = "neutral" }) {
  const cls = tone === "neutral" ? "pill" : `pill ${tone}`;
  return <span className={cls}>{children}</span>;
}

export function confidenceTone(level) {
  const v = confidenceVariant(level);
  if (v === "positive") return "ok";
  if (v === "notice") return "warn";
  if (v === "informative") return "info";
  return "neutral";
}

export function raidTone(signal) {
  const v = raidSignalVariant(signal);
  if (v === "positive") return "ok";
  if (v === "notice") return "warn";
  if (v === "informative") return "info";
  return "neutral";
}

export function Alert({ tone = "info", title, children }) {
  const cls = tone === "info" ? "alert" : `alert ${tone}`;
  return (
    <div className={cls} role="status">
      {title ? <strong>{title}</strong> : null}
      <p>{children}</p>
    </div>
  );
}

export function Loader({ label = "Loading" }) {
  return (
    <div className="loader" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

export function Details({ summary, children }) {
  return (
    <details className="details">
      <summary>{summary}</summary>
      <div className="details-body">{children}</div>
    </details>
  );
}

/** Map tip + scan to verb class and label for the action strip. */
export function actionVerb(play, scanAdviceResult) {
  if (!play.actionable) return { cls: "skip", label: "Skip" };
  if (scanAdviceResult?.verdict === "buy") return { cls: "buy", label: "Buy" };
  if (scanAdviceResult?.verdict === "at_sell") return { cls: "skip", label: "Hold" };
  if (scanAdviceResult?.verdict === "wait") return { cls: "wait", label: "Wait" };
  return { cls: "buy", label: "Run" };
}
