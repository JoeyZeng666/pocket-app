import { z } from 'zod'

// Respect the no-eval content policy even during Zod's optional JIT probe.
z.config({ jitless: true })
