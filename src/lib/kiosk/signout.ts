export const answers = {
  reported: "All reported",
  none: "Nothing to report",
  outstanding: "Report outstanding",
} as const;
export type SignoutAnswer = keyof typeof answers;
export function validAnswer(value: unknown): value is SignoutAnswer {
  return typeof value === "string" && Object.hasOwn(answers, value);
}
