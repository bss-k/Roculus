import type { Violation } from "../api/client";
import { CATEGORY_LABELS, ruleLabel } from "../lib/categories";
import { formatDateTime } from "../lib/format";
import { ModeBadge } from "./ModeBadge";

export function ViolationsTable({ items }: { items: Violation[] }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Mode</th>
            <th>Type</th>
            <th>Rule</th>
            <th>Remote</th>
            <th>Player</th>
            <th>Detail</th>
            <th>Server</th>
          </tr>
        </thead>
        <tbody>
          {items.map((v) => (
            <tr key={v.id}>
              <td className="nowrap">{formatDateTime(v.occurredAt)}</td>
              <td>
                <ModeBadge mode={v.mode} kind="result" />
              </td>
              <td className="nowrap">{CATEGORY_LABELS[v.category]}</td>
              <td className="rule">{ruleLabel(v.rule)}</td>
              <td className="mono">{v.remote ?? <span className="muted">—</span>}</td>
              <td>
                {v.playerName} <span className="muted">({v.playerId})</span>
              </td>
              <td className="detail">{v.detail}</td>
              <td className="mono muted" title={v.serverId}>
                {v.serverId.slice(0, 8)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
