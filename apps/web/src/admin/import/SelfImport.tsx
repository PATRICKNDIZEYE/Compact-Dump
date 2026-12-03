// Settings › Import mail and contacts: the signed-in person copies their own old mailbox, contacts and calendar.
import { Plus } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { SettingsPage, type SettingsCtx } from "@/settings/ui"
import { selfImport } from "./api"
import { FilesPanel, JobList, StartImport, useJobs } from "./ImportPage"

export function SelfImportPage({ ctx }: { ctx: SettingsCtx }) {
  const { jobs, error, reload } = useJobs(selfImport)
  const [starting, setStarting] = useState(false)
  return (
    <SettingsPage title="Import mail and contacts" description="Copy your old mailbox, contacts and calendar into Compact. Your old account is only read, never changed.">
      <div className="flex flex-col gap-5" data-self-import>
        <div><Button onClick={() => setStarting(true)}><Plus /> Start import</Button></div>
        <JobList api={selfImport} jobs={jobs} error={error} reload={reload} onStart={() => setStarting(true)} />
        <FilesPanel />
      </div>
      {starting && <StartImport api={selfImport} onClose={() => setStarting(false)} onStarted={() => { reload(); ctx.notify("Import started") }} />}
    </SettingsPage>
  )
}
