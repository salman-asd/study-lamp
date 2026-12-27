import { BrainCircuit, HardDrive, NotebookPen, Play, Route, Target } from "lucide-react";
import { BrandMark } from "@/components/brand/BrandMark";

const features = [
  { icon: NotebookPen, title: "Notes and bookmarks", text: "Saved beside each lesson, down to the second." },
  { icon: BrainCircuit, title: "AI summaries and quizzes", text: "Check what stuck, using your own AI key." },
  { icon: Target, title: "Goals with pace tracking", text: "See early when you’re falling behind." },
  { icon: Route, title: "A guided roadmap", text: "Turn your interests into ordered steps." },
  { icon: HardDrive, title: "Google Drive library", text: "Keep your videos and documents together." },
];

const marks = [
  { time: "04:12", note: "Definition worth remembering", at: "22%" },
  { time: "11:47", note: "Try this example again", at: "63%" },
];

/** Desktop side panel. Deep pine in both themes, so it uses fixed colours rather than --primary. */
export function LoginShowcase() {
  return (
    <aside className="relative hidden flex-col justify-between gap-8 overflow-hidden bg-[hsl(160_40%_11%)] p-[clamp(2rem,4vw,4rem)] text-[hsl(40_25%_95%)] lg:flex">
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(75%_60%_at_20%_0%,hsl(38_75%_55%/0.28),transparent_70%)]" />

      <div className="relative flex items-center gap-2.5">
        <BrandMark className="size-7" />
        <span className="font-display text-xl font-semibold">Study Lamp</span>
      </div>

      <div className="relative w-full max-w-xl space-y-8">
        <div className="space-y-3">
          <h2 className="font-display text-[clamp(2rem,3.4vw,3.25rem)] font-semibold leading-[1.1]">
            Watch with a purpose. Remember what you learn.
          </h2>
          <p className="max-w-md text-base opacity-75">
            Bring lessons from YouTube, Facebook or your own library to one quiet desk.
          </p>
        </div>

        {/* Illustration of a lesson in progress; decorative sample content. */}
        <div aria-hidden className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm [@media(max-height:760px)]:hidden">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
              <Play className="size-4 fill-current" />
            </span>
            <div className="relative h-1.5 flex-1 rounded-full bg-white/15">
              <div className="h-full w-[63%] rounded-full bg-accent" />
              {marks.map((m) => (
                <span key={m.time} style={{ left: m.at }} className="absolute -top-1 h-3.5 w-1 rounded-full bg-white" />
              ))}
            </div>
          </div>
          <ul className="mt-3 space-y-1.5 text-sm">
            {marks.map((m) => (
              <li key={m.time} className="flex gap-3">
                <span className="tabular-nums text-accent">{m.time}</span>
                <span className="opacity-80">{m.note}</span>
              </li>
            ))}
          </ul>
        </div>

        <ul className="grid gap-x-6 gap-y-5 xl:grid-cols-2">
          {features.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3">
              <Icon className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
              <div>
                <p className="text-sm font-semibold">{title}</p>
                <p className="text-sm opacity-65">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <p className="relative text-sm opacity-60">Your desk, in light or dark.</p>
    </aside>
  );
}
