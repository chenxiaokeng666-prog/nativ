import { z } from 'zod';

// Surfaces quick checks through the gate module, which re-exports this file.
export { runQuickChecks, gitChangedFiles, type QuickResult } from './check-quick.js';

const stringList = z.array(z.string().min(1));

const packageJsonDetect = z
  .object({ anyDependency: stringList.optional(), scripts: stringList.optional() })
  .strict();

const detectSchema = z
  .object({
    allFiles: stringList.optional(),
    anyFiles: stringList.optional(),
    packageJson: packageJsonDetect.optional(),
    pyproject: z.object({ anyDependency: stringList.optional() }).strict().optional(),
  })
  .strict();

const checkSchema = z
  .object({
    id: z.string().min(1),
    kind: z.string().min(1),
    command: z.string().min(1),
    timeoutSeconds: z.number().int().positive().optional(),
    requires: detectSchema.optional(),
    perFile: z.boolean().optional(),
  })
  .strict();

export const packSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
    name: z.string().min(1),
    formatVersion: z.literal(1),
    detect: detectSchema,
    checks: z.array(checkSchema).min(1),
  })
  .strict();

export type CheckPack = z.infer<typeof packSchema>;

/** Parses one pack; the error names the file and the failing field. */
export function parsePack(raw: unknown, file: string): CheckPack {
  const result = packSchema.safeParse(raw);
  if (result.success) return result.data;
  const issues = result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
  throw new Error(`Invalid check pack ${file}: ${issues.join('; ')}`);
}
