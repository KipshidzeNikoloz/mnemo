import type { TagOut } from "../../api/types";

export interface ComposerTemplate {
  id: string;
  label: string;
  description: string;
  body: string;
}

export const NOTE_TEMPLATES: ComposerTemplate[] = [
  {
    id: "daily",
    label: "Daily reflection",
    description: "Highlights, challenges, tomorrow",
    body: "## Daily reflection\n\n**Highlights**\n\n- \n\n**Challenges**\n\n- \n\n**Tomorrow**\n\n- ",
  },
  {
    id: "gratitude",
    label: "Gratitude",
    description: "Three things you are thankful for",
    body: "### Gratitude\n\n- \n- \n- ",
  },
  {
    id: "weekly",
    label: "Weekly review",
    description: "What went well, what was hard, next week",
    body: "## Weekly review\n\n**What went well**\n\n- \n\n**What was hard**\n\n- \n\n**Next week**\n\n- ",
  },
];

export const WRITING_PROMPTS = [
  "What made you feel most alive today?",
  "What is one thing you want to remember about today?",
  "What challenged you, and how did you respond?",
  "What are you grateful for right now?",
  "What would you tell a friend who had your day?",
  "What small step can you take tomorrow?",
];

export const MOOD_PREFIX = "mood-";

export interface MoodOption {
  name: string;
  label: string;
  emoji: string;
}

export const MOOD_OPTIONS: MoodOption[] = [
  { name: "happy", label: "Happy", emoji: "🙂" },
  { name: "calm", label: "Calm", emoji: "😌" },
  { name: "grateful", label: "Grateful", emoji: "🙏" },
  { name: "excited", label: "Excited", emoji: "🤩" },
  { name: "tired", label: "Tired", emoji: "😴" },
  { name: "stressed", label: "Stressed", emoji: "😖" },
  { name: "sad", label: "Sad", emoji: "😔" },
  { name: "anxious", label: "Anxious", emoji: "😟" },
];

export function moodTagFor(tags: TagOut[]): TagOut | undefined {
  return tags.find((tag) => tag.name.toLowerCase().startsWith(MOOD_PREFIX));
}

export function moodLabelFor(tags: TagOut[]): string | undefined {
  const moodTag = moodTagFor(tags);
  if (!moodTag) return undefined;
  const name = moodTag.name.toLowerCase();
  return (
    MOOD_OPTIONS.find((option) => `${MOOD_PREFIX}${option.name}` === name)?.label ??
    moodTag.name
  );
}
