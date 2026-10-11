import { z } from 'zod';

export const LANGUAGES = ['pl', 'uk', 'en'] as const;
export const MAX_SENTENCE_LENGTH = 600;
export const MAX_WORD_LENGTH = 60;

export type Language = (typeof LANGUAGES)[number];

const WordSchema = z.strictObject({
  text: z.string().min(1).max(MAX_WORD_LENGTH),
  start: z.int().min(0).max(MAX_SENTENCE_LENGTH),
});

export const LookupRequestSchema = z
  .strictObject({
    lang: z.enum(LANGUAGES),
    target: z.enum(LANGUAGES),
    sentence: z.string().min(1).max(MAX_SENTENCE_LENGTH),
    word: WordSchema.nullable(),
  })
  .refine(({ sentence, word }) => !word || isWordAt(sentence, word));

function isWordAt(sentence: string, word: z.infer<typeof WordSchema>): boolean {
  return sentence.slice(word.start, word.start + word.text.length) === word.text;
}

const shortText = (max: number) => z.string().trim().max(max);

export const WordInfoSchema = z.object({
  lemma: shortText(80).min(1),
  lemmaTranslation: shortText(160).min(1),
  inContext: shortText(160),
  grammar: shortText(160),
  phrase: shortText(120),
  phraseTranslation: shortText(200),
});

export const SentenceInfoSchema = z.object({
  translation: shortText(1500).min(1),
});

export type LookupRequest = z.infer<typeof LookupRequestSchema>;
export type WordInfo = z.infer<typeof WordInfoSchema>;
export type SentenceInfo = z.infer<typeof SentenceInfoSchema>;
