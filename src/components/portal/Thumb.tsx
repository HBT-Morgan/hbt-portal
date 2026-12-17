import type { Course } from "@/lib/portal";

export function Thumb({ course, className }: { course: Pick<Course, "thumbnail_url" | "title">; className?: string }) {
  return course.thumbnail_url ? (
    <img src={course.thumbnail_url} alt={course.title} className={`${className} rounded-none object-cover`} />
  ) : (
    <div className={`${className} flex items-center justify-center bg-gradient-to-br from-primary/80 to-primary`}>
      <span className="px-4 text-center font-display text-lg text-primary-foreground">{course.title}</span>
    </div>
  );
}
