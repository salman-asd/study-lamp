import Link from "next/link";
import { BookOpenCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/** The app mark at the top of phone screens, where the sidebar (and its logo) is hidden. */
export function MobileLogo({ className }: { className?: string }) {
  return (
    <Link
      href="/dashboard"
      aria-label="Study Lamp home"
      className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-md hover:bg-secondary md:hidden print:hidden", className)}
    >
      <BookOpenCheck className="h-6 w-6 text-accent" />
    </Link>
  );
}
