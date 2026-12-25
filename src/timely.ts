import { useMemo } from 'react';
import type { AppData, ClassItem } from './types';
import { classesNaming, findClasses, perashaNow } from './util';
import { matches } from './search';

// The same timely shortcuts the phone feed has: this week's parasha, a holiday coming up, today's daf.
export function useTimely(data: AppData) {
  return useMemo(() => {
    const now = new Date();
    const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const sc = data.shortcuts;
    const daf = sc?.daf[key];
    const days = sc?.holiday ? (new Date(sc.holiday.date + 'T12:00:00').getTime() - now.getTime()) / 86400000 : 99;
    const ids = (list: ClassItem[]) => new Set(list.map((c) => c.id));
    const week = perashaNow(data, now);
    return ([
      week && { id: 'wk:perasha', label: `Perasha: ${week.name}`, ids: ids(week.search.flatMap((x) => classesNaming(data, x))) },
      sc?.holiday && days <= 42 && { id: 'wk:holiday', label: sc.holiday.name, ids: ids((sc.holiday.search || [sc.holiday.name]).flatMap((x) => classesNaming(data, x))) },
      daf && { id: 'wk:daf', label: `Today’s daf: ${daf.tractate} ${daf.page}`, ids: ids(findClasses(data, `${daf.tractate} ${daf.page}`).filter((c) => matches(`${daf.tractate} ${daf.page}`, c.title))) },
    ].filter(Boolean) as { id: string; label: string; ids: Set<string> }[]).filter((x) => x.ids.size > 0);
  }, [data]);
}
