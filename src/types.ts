export type Teacher = { id: string; name: string; title: string; bio: string; photo: string; photoSmall?: string; affiliations: string[]; feed: string; show?: boolean }; // show: a podcast with many speakers, listed like a teacher
export type ClassItem = { id: string; sid?: string; teacherId: string; show?: string; also?: string[]; // also: other teachers who gave the class with teacherId (it is listed on their pages too)
  title: string; date: string; durationSec: number; audioUrl: string; youtubeId?: string; instagram?: string; spotify?: string; image: string; link: string; topic: string | null; kind: 'audio' | 'video'; chapters?: [number, string][]; summary?: string; film?: boolean };
// What the AI step wrote for a class: m summary, s subjects, q questions it answers, c key words for each part, t words said.
export type SearchEntry = { i: string; m: string; s: string; q: string; c: string[]; t: string };
export type WeeklyClass = { day: string; time: string; teacherId: string; teacherName: string; title: string; mode: 'zoom' | 'inperson' | 'both'; location: string; lockedZoom: string; lockedAddress: string; from?: string; through?: string }; // from/through: the dates it runs (YYYY-MM-DD); shown only on its day within them
export type Notice = { date: string; text: string };
export type Erub = { id: string; name: string; short: string; url: string; status: 'up' | 'down' | 'checked' | 'unknown'; date: string | null; fresh: boolean };
export type Resource = { category: string; name: string; area: string; note: string; open?: boolean; phone?: string; email?: string; lockedPhone: string; lockedEmail?: string };
export type Shortcuts = { daf: Record<string, { tractate: string; page: number }>; perasha: { name: string; search: string[]; shabbat: string; ends?: string | null } | null; perashaNext?: { name: string; search: string[]; shabbat: string } | null; holiday: { name: string; date: string; search?: string[] } | null };
export type Doc = { id: string; teacherId: string; title: string; date: string; url: string; file?: string }; // file: the site's own copy, read in the app
export type AppData = {
  reader?: { label: string; pieces: number; letters?: number }; // the weekly Shabbat Reader, when an issue is out
  olderFailed?: boolean; // the older classes could not be fetched: searches say so and offer to try again
  older?: number; // classes still on their way: the newest arrive first, the archive follows in the background
  docs?: Doc[];
  shortcuts?: Shortcuts;
  generatedAt: string; topics: string[]; teachers: Teacher[]; classes: ClassItem[];
  schedule: { weekly: WeeklyClass[]; notices: Notice[] };
  resources: Resource[]; resourceCategories: string[]; erub: Erub[];
  links: { giveLively: string; officeEmail: string; newsletter: string; addressContact?: { name: string; sms: string } | null; connect?: { label: string; note: string; url: string }[] }; hasLockedDetails: boolean; analytics?: { goatcounter?: string } | null;
};

// The weekly Shabbat Reader: divrei Torah from the affiliated shuls' newsletters, exactly as they printed them.
export interface ReaderPiece { id: string; title: string; writer: string; note?: string; html: string }
export interface ReaderSection { name: string; pieces: ReaderPiece[] }
// A whole newsletter, shown as its shul sent it. `file` is the copy kept with the site; without one it opens at the shul's own address.
export interface ReaderLetter { shul: string; title: string; url: string; file?: string; outside?: boolean; inside?: string[]; more?: { label: string; url: string }[] }
export interface ReaderIssue { title: string; label: string; sections: ReaderSection[]; closing?: ReaderSection[]; letters?: ReaderLetter[] }
