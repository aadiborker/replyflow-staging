import { getCurrentAccount, toErrorResponse } from '@/lib/auth/account'

export async function GET() {
  try {
    const { accountId, supabase } = await getCurrentAccount()
    const tags: { id: string; name: string }[] = []
    let after: string | undefined

    while (true) {
      const query = supabase
        .from('tags')
        .select('id, name')
        .eq('account_id', accountId)
        .order('id')
        .limit(500)
      if (after) query.gt('id', after)
      const { data, error } = await query
      if (error) throw error
      if (!data.length) break
      tags.push(...data)
      after = data[data.length - 1].id
    }

    tags.sort((a, b) => a.name.localeCompare(b.name))
    return Response.json({ tags }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    return toErrorResponse(error)
  }
}
