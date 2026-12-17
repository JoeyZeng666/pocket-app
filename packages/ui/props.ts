import { z } from 'zod'
export const optional = z.string().nullish()
export const scalar = z.union([z.string(), z.number()])
