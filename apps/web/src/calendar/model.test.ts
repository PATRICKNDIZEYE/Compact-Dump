import { describe, expect, it } from "vitest"
import { blankDraft, draftFrom, eventFromDraft, guestsOf, iOrganize, joinUrl, movePatch, myStatus, occurrences, schedulable, type JEvent } from "./model"

const TZ = "Africa/Kigali"
const base: JEvent = { id: "e1", calendarIds: { c1: true }, title: "Standup", start: "2026-11-30T09:00:00", timeZone: TZ, duration: "PT30M" }

describe("occurrences", () => {
  it("places a zoned event at the right instant", () => {
    const [o] = occurrences([base], new Date("2026-11-29T00:00:00Z"), new Date("2026-12-02T00:00:00Z"), TZ)
    expect(o!.start.toISOString()).toBe("2026-11-30T07:00:00.000Z")
    expect(o!.end.toISOString()).toBe("2026-11-30T07:30:00.000Z")
  })
  it("expands a series, skips excluded dates and applies moved occurrences", () => {
    const ev: JEvent = {
      ...base, recurrenceRules: [{ frequency: "daily" }],
      recurrenceOverrides: { "2026-12-01T09:00:00": { excluded: true }, "2026-12-02T09:00:00": { start: "2026-12-02T11:00:00", title: "Late standup" } },
    }
    const os = occurrences([ev], new Date("2026-11-29T22:00:00Z"), new Date("2026-12-03T22:00:00Z"), TZ)
    expect(os.map((o) => [o.rid, o.title, o.start.toISOString()])).toEqual([
      ["2026-11-30T09:00:00", "Standup", "2026-11-30T07:00:00.000Z"],
      ["2026-12-02T09:00:00", "Late standup", "2026-12-02T09:00:00.000Z"],
      ["2026-12-03T09:00:00", "Standup", "2026-12-03T07:00:00.000Z"],
    ])
    expect(os[0]!.key).toBe("e1~2026-11-30T09:00:00")
  })
})

describe("participants", () => {
  const ev: JEvent = {
    ...base, organizerCalendarAddress: "mailto:elena@x.test",
    participants: {
      o: { calendarAddress: "mailto:elena@x.test", roles: { owner: true, attendee: true }, participationStatus: "accepted", name: "Elena" },
      a: { calendarAddress: "mailto:amara@x.test", roles: { attendee: true }, participationStatus: "tentative", name: "Amara" },
      s: { email: "sofia@x.test", roles: { attendee: true } },
    },
  }
  it("knows who organises and each guest's reply", () => {
    expect(iOrganize(ev, ["elena@x.test"])).toBe(true)
    expect(iOrganize(ev, ["amara@x.test"])).toBe(false)
    expect(myStatus(ev, ["amara@x.test"])).toBe("tentative")
    expect(guestsOf(ev).map((g) => [g.email, g.status, g.organizer])).toEqual([
      ["elena@x.test", "accepted", true], ["amara@x.test", "tentative", false], ["sofia@x.test", "needs-action", false],
    ])
  })
  it("rewrites email-only participants as mailto: addresses so the server can schedule", () => {
    const s = schedulable(ev, "elena@x.test")!
    expect(s.participants!.s!.calendarAddress).toBe("mailto:sofia@x.test")
    expect(s.participants!.s!.email).toBeUndefined()
  })
})

describe("drafts", () => {
  it("round-trips a weekly meeting with guests, video link and reminder", () => {
    const d = blankDraft(new Date(2026, 11, 7, 10, 0), new Date(2026, 11, 7, 11, 30), "c1")
    Object.assign(d, { title: "Planning", guests: [{ name: "Amara", email: "amara@x.test" }], freq: "weekly", days: ["mo", "we"], ends: "count", count: 4, video: "https://meet.example.com/x", reminder: 15 })
    const local = Intl.DateTimeFormat().resolvedOptions().timeZone // the app always edits in the browser's zone
    const ev = eventFromDraft(d, local, { email: "elena@x.test", name: "Elena" })
    expect(ev.duration).toBe("PT1H30M")
    expect(ev.organizerCalendarAddress).toBe("mailto:elena@x.test")
    expect(Object.values(ev.participants!).map((p) => [p.calendarAddress, p.participationStatus])).toEqual([["mailto:elena@x.test", "accepted"], ["mailto:amara@x.test", "needs-action"]])
    expect(ev.recurrenceRules![0]).toMatchObject({ frequency: "weekly", count: 4, byDay: [{ day: "mo" }, { day: "we" }] })
    expect(joinUrl({ ...ev, id: "n" })).toBe("https://meet.example.com/x")
    const back = draftFrom({ ...ev, id: "n" }, local, ["elena@x.test"])
    expect(back).toMatchObject({ title: "Planning", freq: "weekly", ends: "count", count: 4, reminder: 15, video: "https://meet.example.com/x", startTime: d.startTime, endTime: d.endTime })
    expect(back.guests.map((g) => g.email)).toEqual(["amara@x.test"])
  })
  it("finds a join link in the description when there is no video link", () => {
    expect(joinUrl({ ...base, description: "Dial in: https://zoom.us/j/123 (pw 1)" })).toBe("https://zoom.us/j/123")
  })
  it("moves one occurrence with an override and a plain event by its start", () => {
    const [o] = occurrences([{ ...base, recurrenceRules: [{ frequency: "daily" }] }], new Date("2026-11-30T00:00:00Z"), new Date("2026-11-30T23:00:00Z"), TZ)
    const p = movePatch(o!, new Date("2026-11-30T08:00:00Z"), new Date("2026-11-30T09:00:00Z"), TZ)
    expect(p).toEqual({ "recurrenceOverrides/2026-11-30T09:00:00": { start: "2026-11-30T10:00:00", duration: "PT1H" } })
    const [q] = occurrences([base], new Date("2026-11-30T00:00:00Z"), new Date("2026-11-30T23:00:00Z"), TZ)
    expect(movePatch(q!, new Date("2026-12-01T12:00:00Z"), new Date("2026-12-01T12:30:00Z"), TZ)).toEqual({ start: "2026-12-01T14:00:00", duration: "PT30M" })
  })
})
