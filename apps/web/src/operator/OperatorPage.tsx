// /operator: for the team running this Fllare server (FLLARE_OPERATORS). Every workspace with its domain
// status and people, suspend or restore one, and one-time signup invite codes.
import { ArrowLeft, KeyRound, Loader2, RotateCw } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Confirm, CopyButton, ErrorBox, Panel, Status, ago } from "@/admin/ui"
import { operator, type OperatorWorkspace } from "@/signup/api"
import { Wordmark } from "@/Wordmark"

const errText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.")
const DOMAIN_WORDS: Record<string, string> = { pending: "Waiting for DNS", verified: "Adding records", records_ready: "Connected", live: "Live" }

export function OperatorPage() {
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [list, setList] = useState<OperatorWorkspace[] | null>(null)
  const [mode, setMode] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<OperatorWorkspace | null>(null)
  const [invites, setInvites] = useState<Awaited<ReturnType<typeof operator.invites>>["invites"]>([])
  const [note, setNote] = useState("")
  const [code, setCode] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setError(null)
    operator.workspaces().then((r) => { setList(r.workspaces); setMode(r.signupMode) }).catch((e) => setError(errText(e)))
    operator.invites().then((r) => setInvites(r.invites)).catch(() => undefined)
  }, [])
  useEffect(() => { operator.me().then((m) => { setAllowed(m.isOperator); if (m.isOperator) load() }).catch(() => setAllowed(false)) }, [load])

  const restore = async (w: OperatorWorkspace) => { try { await operator.unsuspend(w.id); load() } catch (e) { setError(errText(e)) } }
  const newCode = async () => {
    setBusy(true)
    try { setCode((await operator.createInvite(note.trim(), 30)).code); setNote(""); load() } catch (e) { setError(errText(e)) } finally { setBusy(false) }
  }

  return (
    <div className="min-h-svh bg-background text-foreground" data-operator>
      <header className="flex h-14 items-center gap-4 border-b px-5">
        <Wordmark height={20} />
        <span className="font-mono text-xs tracking-[0.08em] text-muted-foreground uppercase">Operator</span>
        <Button asChild variant="ghost" size="sm" className="ms-auto"><a href="/"><ArrowLeft /> Back to Fllare</a></Button>
      </header>
      <main className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-8">
        {allowed === false ? (
          <p className="text-muted-foreground" role="alert">This page is for the people who run this Fllare server.</p>
        ) : allowed === null ? (
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading" />
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1"><h1 className="text-xl font-semibold tracking-[-0.02em]">Workspaces</h1><p className="text-[13px] text-muted-foreground">Signup is <b className="font-medium text-foreground">{mode}</b> (FLLARE_SIGNUP_MODE).</p></div>
              <Button variant="outline" size="sm" onClick={load}><RotateCw /> Refresh</Button>
            </div>
            {error && <ErrorBox message={error} onRetry={load} />}
            <Panel>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]" data-operator-table>
                  <thead className="border-b text-xs text-muted-foreground"><tr className="h-9 [&>th]:px-4 [&>th]:text-start [&>th]:font-medium"><th>Workspace</th><th>Domain</th><th>People</th><th>Created</th><th>Status</th><th><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {(list ?? []).map((w) => (
                      <tr key={w.id} className="border-b last:border-b-0 [&>td]:px-4 [&>td]:py-2.5" data-workspace={w.primaryDomain}>
                        <td><span className="font-medium">{w.name}</span><span className="block text-xs text-muted-foreground">{w.owner}</span></td>
                        <td><span className="font-mono">{w.primaryDomain}</span><span className="block text-xs text-muted-foreground">{DOMAIN_WORDS[w.domain.status] ?? w.domain.status}</span></td>
                        <td className="tabular-nums">{w.users}</td>
                        <td>{ago(w.createdAt)}</td>
                        <td><Status tone={w.status === "active" ? "ok" : "bad"}>{w.status === "active" ? "Active" : "Suspended"}</Status></td>
                        <td className="text-end">{w.status === "active"
                          ? <Button variant="ghost" size="sm" onClick={() => setConfirm(w)} data-suspend>Suspend</Button>
                          : <Button variant="outline" size="sm" onClick={() => void restore(w)} data-unsuspend>Restore</Button>}</td>
                      </tr>
                    ))}
                    {list && list.length === 0 && <tr><td colSpan={6} className="px-4 py-6 text-center text-muted-foreground">No workspaces yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </Panel>
            <Panel title="Signup invite codes" action={<span className="text-xs text-muted-foreground">Needed when signup is “invite”. Each works once, for 30 days.</span>}>
              <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
                <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Who is it for? (optional)" aria-label="Note" className="h-8 max-w-xs" />
                <Button size="sm" onClick={() => void newCode()} disabled={busy} data-new-invite><KeyRound /> New code</Button>
                {code && <span className="flex items-center gap-1 font-mono text-sm" data-invite-code={code}>{code}<CopyButton text={code} label="Copy code" /></span>}
              </div>
              <ul>
                {invites.map((i) => (
                  <li key={i.hint + i.createdAt} className="flex flex-wrap gap-x-4 border-b px-4 py-2 text-[13px] last:border-b-0">
                    <span className="font-mono">…{i.hint}</span><span className="flex-1 text-muted-foreground">{i.note || "No note"}</span>
                    <span className="text-muted-foreground">{i.usedBy ? `Used by ${i.usedBy}` : `Expires ${new Date(i.expiresAt).toLocaleDateString([], { day: "numeric", month: "short" })}`}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          </>
        )}
      </main>
      {confirm && (
        <Confirm title={`Suspend ${confirm.name}?`} destructive action="Suspend workspace"
          description={`Everyone at ${confirm.primaryDomain} is signed out and can’t sign in until you restore it. Mail keeps arriving.`}
          onConfirm={async () => { await operator.suspend(confirm.id); setConfirm(null); load() }} onClose={() => setConfirm(null)} />
      )}
    </div>
  )
}
