export type ArticleSection = 'haiti' | 'world' | 'interviews' | 'analysis' | 'history' | 'general';
export type ArticleStatus = 'published' | 'draft';

export const VALID_SECTIONS: ArticleSection[] = [
  'haiti',
  'world',
  'interviews',
  'analysis',
  'history',
  'general',
];

export const HAITI_SUBSECTION_TAGS: Record<string, string[]> = {
  grenadye: ['grenadye'],
  grenadyez: ['grenadyez'],
  abroad: ['abroad'],
  championship: ['championship'],
  youth: ['youth'],
};

export const WORLD_SUBSECTION_TAGS: Record<string, string[]> = {
  europe: ['europe', 'laliga', 'premier-league', 'serie-a', 'bundesliga', 'ligue-1', 'ucl'],
  international: ['international', 'world-cup', 'concacaf', 'copa-america', 'afcon', 'euros'],
  leagues: ['leagues', 'mls', 'liga-mx', 'south-america', 'brasileirao', 'other-leagues'],
};

export const ANALYSIS_SUBSECTION_TAGS: Record<string, string[]> = {
  'match-reports': ['match-reports', 'match-report'],
  tactical: ['tactical', 'tactics', 'tactical-analysis'],
  opinion: ['opinion', 'editorial', 'editorials'],
};

export const HISTORY_SUBSECTION_TAGS: Record<string, string[]> = {
  archives: ['archives', 'archive', 'historical-archives'],
  legends: ['legends', 'legend', 'football-legends'],
  documentaries: ['documentaries', 'documentary'],
};

export const ALL_HAITI_SUBSECTIONS = Object.keys(HAITI_SUBSECTION_TAGS);
export const ALL_WORLD_SUBSECTIONS = Object.keys(WORLD_SUBSECTION_TAGS);
export const ALL_ANALYSIS_SUBSECTIONS = Object.keys(ANALYSIS_SUBSECTION_TAGS);
export const ALL_HISTORY_SUBSECTIONS = Object.keys(HISTORY_SUBSECTION_TAGS);

export const ALL_HAITI_TAGS = Array.from(
  new Set(['haiti', ...Object.values(HAITI_SUBSECTION_TAGS).flat()])
);

export const ALL_WORLD_TAGS = Array.from(
  new Set(['world', ...Object.values(WORLD_SUBSECTION_TAGS).flat()])
);

export const ALL_INTERVIEWS_TAGS = ['interviews', 'interview', 'exclusive', 'q-and-a'];

export const ALL_ANALYSIS_TAGS = Array.from(
  new Set(['analysis', ...Object.values(ANALYSIS_SUBSECTION_TAGS).flat()])
);

export const ALL_HISTORY_TAGS = Array.from(
  new Set(['history', ...Object.values(HISTORY_SUBSECTION_TAGS).flat()])
);

export const EVENT_CATEGORIES = ['general', 'stadium-tours', 'watch-parties'] as const;
export const PRODUCT_CATEGORIES = ['jerseys', 'streetwear', 'accessories', 'footwear', 'training'] as const;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUUID(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function getTagsForSubsection(subsection: string): string[] {
  const key = subsection.toLowerCase();
  if (HAITI_SUBSECTION_TAGS[key]) return HAITI_SUBSECTION_TAGS[key];
  if (WORLD_SUBSECTION_TAGS[key]) return WORLD_SUBSECTION_TAGS[key];
  if (ANALYSIS_SUBSECTION_TAGS[key]) return ANALYSIS_SUBSECTION_TAGS[key];
  if (HISTORY_SUBSECTION_TAGS[key]) return HISTORY_SUBSECTION_TAGS[key];
  return [key];
}

export function normalizeTags(tags?: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  return Array.from(
    new Set(
      tags
        .map((t) => String(t).trim().toLowerCase().replace(/\s+/g, '-'))
        .filter(Boolean)
    )
  );
}

export function inferSectionAndSubsection(
  explicitSection?: string | null,
  explicitSubsection?: string | null,
  tags: string[] = []
): { section: ArticleSection; subsection: string | null; syncedTags: string[] } {
  const normalizedTags = normalizeTags(tags);
  let section: ArticleSection | null =
    explicitSection && (VALID_SECTIONS as string[]).includes(explicitSection)
      ? (explicitSection as ArticleSection)
      : null;
  let subsection: string | null = explicitSubsection
    ? explicitSubsection.trim().toLowerCase()
    : null;

  // Validate subsection matches section if provided
  if (subsection && ALL_HAITI_SUBSECTIONS.includes(subsection)) {
    section = 'haiti';
  } else if (subsection && ALL_WORLD_SUBSECTIONS.includes(subsection)) {
    section = 'world';
  } else if (subsection && ALL_ANALYSIS_SUBSECTIONS.includes(subsection)) {
    section = 'analysis';
  } else if (subsection && ALL_HISTORY_SUBSECTIONS.includes(subsection)) {
    section = 'history';
  }

  // Sections without subsections always clear subsection
  if (section === 'interviews' || section === 'general') {
    subsection = null;
  }

  // Infer from tags if subsection missing (only when section is unset or matches)
  if (!subsection && (!section || section === 'haiti')) {
    for (const [sub, subTags] of Object.entries(HAITI_SUBSECTION_TAGS)) {
      if (normalizedTags.some((t) => subTags.includes(t))) {
        subsection = sub;
        if (!section) section = 'haiti';
        break;
      }
    }
  }

  if (!subsection && (!section || section === 'world')) {
    for (const [sub, subTags] of Object.entries(WORLD_SUBSECTION_TAGS)) {
      if (normalizedTags.some((t) => subTags.includes(t))) {
        subsection = sub;
        if (!section) section = 'world';
        break;
      }
    }
  }

  if (!subsection && (!section || section === 'analysis')) {
    for (const [sub, subTags] of Object.entries(ANALYSIS_SUBSECTION_TAGS)) {
      if (normalizedTags.some((t) => subTags.includes(t))) {
        subsection = sub;
        if (!section) section = 'analysis';
        break;
      }
    }
  }

  if (!subsection && (!section || section === 'history')) {
    for (const [sub, subTags] of Object.entries(HISTORY_SUBSECTION_TAGS)) {
      if (normalizedTags.some((t) => subTags.includes(t))) {
        subsection = sub;
        if (!section) section = 'history';
        break;
      }
    }
  }

  if (!section) {
    if (normalizedTags.some((t) => ALL_HAITI_TAGS.includes(t))) {
      section = 'haiti';
    } else if (normalizedTags.some((t) => ALL_WORLD_TAGS.includes(t))) {
      section = 'world';
    } else if (normalizedTags.some((t) => ALL_ANALYSIS_TAGS.includes(t))) {
      section = 'analysis';
    } else if (normalizedTags.some((t) => ALL_HISTORY_TAGS.includes(t))) {
      section = 'history';
    } else if (normalizedTags.some((t) => ALL_INTERVIEWS_TAGS.includes(t))) {
      section = 'interviews';
    } else {
      section = 'general';
    }
  }

  // Ensure canonical subsection tag is included in tags for backwards compatibility
  const syncedSet = new Set(normalizedTags);
  if (subsection && section !== 'general' && section !== 'interviews') {
    syncedSet.add(subsection);
  }

  return {
    section,
    subsection: section === 'general' || section === 'interviews' ? null : subsection,
    syncedTags: Array.from(syncedSet),
  };
}
