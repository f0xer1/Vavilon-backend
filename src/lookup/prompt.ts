import type { Language, LookupRequest } from './schema.js';

export interface StructuredPrompt {
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
}

const LANGUAGE_NAMES: Record<Language, string> = {
  pl: 'Polish',
  uk: 'Ukrainian',
  en: 'English',
};

function objectSchema(fields: Record<string, string>): Record<string, unknown> {
  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(fields).map(([name, description]) => [name, { type: 'string', description }]),
    ),
    required: Object.keys(fields),
    additionalProperties: false,
  };
}

function answerLanguage({ lang, target }: LookupRequest): string {
  const name = LANGUAGE_NAMES[target];
  return lang === target ? `simple ${name}, explaining instead of translating` : name;
}

export function wordPrompt(request: LookupRequest & { word: NonNullable<LookupRequest['word']> }) {
  const source = LANGUAGE_NAMES[request.lang];
  const target = answerLanguage(request);
  return {
    system: [
      `You are a precise dictionary for a learner of ${source}.`,
      `You get one ${source} sentence and one word from it with its character position.`,
      `Describe that word exactly as it is used in this sentence. Write every translation and note in ${target}.`,
      'Keep every field short and never invent meanings the sentence does not support.',
    ].join(' '),
    user: `Sentence: ${request.sentence}\nWord: ${request.word.text}\nPosition: ${request.word.start}`,
    schemaName: 'word_lookup',
    schema: objectSchema({
      lemma: `Dictionary form in ${source}: infinitive for verbs, nominative singular for nouns and pronouns, masculine nominative singular for adjectives; the word itself if it never changes.`,
      lemmaTranslation: `Meaning of the dictionary form in this sense, 1-4 words, in ${target}.`,
      inContext: `Translation of the word as used in this sentence, in ${target}.`,
      grammar: `Grammatical form in ${target}: part of speech and, when relevant, case, number, gender, person, tense, aspect. Empty string for words that never change.`,
      phrase: `If the word belongs to a fixed expression or idiom in this sentence, that expression in its dictionary form in ${source}; otherwise an empty string.`,
      phraseTranslation: `Meaning of that expression in ${target}; empty string when there is no expression.`,
    }),
  } satisfies StructuredPrompt;
}

export function sentencePrompt(request: LookupRequest): StructuredPrompt {
  const source = LANGUAGE_NAMES[request.lang];
  const target = answerLanguage(request);
  return {
    system: [
      `You help a learner of ${source} understand a sentence.`,
      `Translate the ${source} sentence into natural ${target}, faithfully and completely, keeping names as they are.`,
    ].join(' '),
    user: request.sentence,
    schemaName: 'sentence_lookup',
    schema: objectSchema({
      translation: `The whole sentence in ${target}.`,
    }),
  };
}
