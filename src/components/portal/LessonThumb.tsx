/** Lesson thumbnail, or a navy tile with the lesson number when there is none. */
export function LessonThumb({ url, number, title, className = "" }: { url?: string | null | undefined; number: number; title: string; className?: string }) {
  return url ? (
    <img src={url} alt="" loading="lazy" className={`aspect-video shrink-0 rounded-md object-cover ${className}`} data-lesson-thumb={title} />
  ) : (
    <div aria-hidden className={`flex aspect-video shrink-0 items-center justify-center rounded-md bg-gradient-to-br from-navy-from to-navy-to font-display text-primary-foreground ${className}`} data-lesson-thumb={title}>
      {number}
    </div>
  );
}
