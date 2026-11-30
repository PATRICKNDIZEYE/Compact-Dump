// The record set a domain needs: required first, recommended after, each with copy buttons and a live status.
import { Fragment } from "react"

import { Chip, CopyButton, Mono, Status } from "../ui"
import { GROUP_TITLES, relativeHost, sortRecords, type DomainRecord, type RecordStatus } from "./api"

const WORDS: Record<RecordStatus, string> = { ok: "Found", missing: "Not found yet", conflict: "Needs a change", unknown: "Couldn’t check" }

export function StatusBadge({ status }: { status: RecordStatus }) {
  const tone = status === "ok" ? "ok" : status === "conflict" ? "bad" : status === "missing" ? "pending" : "off"
  return <Status tone={tone}>{WORDS[status]}</Status>
}

function Row({ r, domain }: { r: DomainRecord; domain: string }) {
  const rel = relativeHost(r.name, domain)
  return (
    <tr className="border-b align-top last:border-b-0 [&>td]:px-4 [&>td]:py-2.5" data-record={r.id} data-status={r.status}>
      <td className="w-28">
        <span className="dns-rtype font-mono text-xs font-medium">{r.type}</span>
        <span className="block text-xs text-muted-foreground">{GROUP_TITLES[r.group] ?? r.group}</span>
      </td>
      <td className="w-64">
        <span className="flex items-start gap-1"><Mono className="break-all">{r.name}</Mono><CopyButton text={r.name} label="Copy host" /></span>
        {rel !== r.name && <span className="mt-0.5 block text-xs text-muted-foreground">Some registrars want just <Mono>{rel}</Mono></span>}
      </td>
      <td>
        <span className="flex items-start gap-1"><Mono className="line-clamp-4 break-all">{r.value}</Mono><CopyButton text={r.value} label="Copy value" /></span>
        {r.status === "conflict" && r.found.length > 0 && <span className="mt-1 block text-xs text-muted-foreground">Today: <Mono className="break-all">{r.found.join("  ·  ")}</Mono></span>}
      </td>
      <td className="w-44">
        <StatusBadge status={r.status} />
        {r.status !== "ok" && r.detail && <span className="mt-0.5 block text-xs text-muted-foreground">{r.detail}</span>}
      </td>
    </tr>
  )
}

export function RecordsTable({ records, domain }: { records: DomainRecord[]; domain: string }) {
  const sorted = sortRecords(records)
  const required = sorted.filter((r) => r.required)
  const optional = sorted.filter((r) => !r.required)
  return (
    <table className="dns-table w-full text-[13px]">
      <thead className="border-b text-xs text-muted-foreground">
        <tr className="h-8 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Type</th><th>Host</th><th>Value</th><th>Live status</th></tr>
      </thead>
      <tbody>
        {([["Required", required], ["Recommended", optional]] as const).map(([title, rs]) => rs.length > 0 && (
          <Fragment key={title}>
            <tr className="border-b bg-panel/60"><th colSpan={4} scope="colgroup" className="h-8 px-4 text-start text-xs font-medium text-ink-2">
              {title} <Chip className="ms-1">{rs.filter((r) => r.status === "ok").length} of {rs.length}</Chip>
            </th></tr>
            {rs.map((r) => <Row key={r.id} r={r} domain={domain} />)}
          </Fragment>
        ))}
      </tbody>
    </table>
  )
}
