export type ArticleSection = 'haiti' | 'world' | 'general';
export type ArticleStatus = 'published' | 'draft';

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

export const ALL_HAITI_SUBSECTIONS = Object.keys(HAITI_SUBSECTION_TAGS);
export const ALL_WORLD_SUBSECTIONS = Object.keys(WORLD_SUBSECTION_TAGS);

export const ALL_HAITI_TAGS = Array.from(
  new Set(['haiti', ...Object.values(HAITI_SUBSECTION_TAGS).flat()])
);

export const ALL_WORLD_TAGS = Array.from(
  new Set(['world', ...Object.values(WORLD_SUBSECTION_TAGS).flat()])
);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUUID(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function getTagsForSubsection(subsection: string): string[] {
  const key = subsection.toLowerCase();
  if (HAITI_SUBSECTION_TAGS[key]) return HAITI_SUBSECTION_TAGS[key];
  if (WORLD_SUBSECTION_TAGS[key]) return WORLD_SUBSECTION_TAGS[key];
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
    explicitSection === 'haiti' || explicitSection === 'world' || explicitSection === 'general'
      ? explicitSection
      : null;
  let subsection: string | null = explicitSubsection
    ? explicitSubsection.trim().toLowerCase()
    : null;

  // Validate subsection matches section if both provided
  if (subsection && ALL_HAITI_SUBSECTIONS.includes(subsection)) {
    section = 'haiti';
  } else if (subsection && ALL_WORLD_SUBSECTIONS.includes(subsection)) {
    section = 'world';
  }

  // Infer from tags if subsection missing
  if (!subsection) {
    for (const [sub, subTags] of Object.entries(HAITI_SUBSECTION_TAGS)) {
      if (normalizedTags.some((t) => subTags.includes(t))) {
        subsection = sub;
        if (!section) section = 'haiti';
        break;
      }
    }
  }

  if (!subsection) {
    for (const [sub, subTags] of Object.entries(WORLD_SUBSECTION_TAGS)) {
      if (normalizedTags.some((t) => subTags.includes(t))) {
        subsection = sub;
        if (!section) section = 'world';
        break;
      }
    }
  }

  if (!section) {
    if (normalizedTags.some((t) => ALL_HAITI_TAGS.includes(t))) {
      section = 'haiti';
    } else if (normalizedTags.some((t) => ALL_WORLD_TAGS.includes(t))) {
      section = 'world';
    } else {
      section = 'general';
    }
  }

  // Ensure canonical subsection tag is included in tags for backwards compatibility
  const syncedSet = new Set(normalizedTags);
  if (subsection) {
    syncedSet.add(subsection);
  }

  return {
    section,
    subsection: section === 'general' ? null : subsection,
    syncedTags: Array.from(syncedSet),
  };
}

