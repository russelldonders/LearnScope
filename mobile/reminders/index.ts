import { handle } from './edge.mjs'

// oxlint-disable-next-line no-undef -- Supabase Edge provides the Deno runtime
Deno.serve(request => handle(request, name => Deno.env.get(name)))
