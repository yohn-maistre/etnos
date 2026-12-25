import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Etnos } from '../src/core/store.ts'
import { api } from '../src/core/api.ts'

test('AT Spaces bridge is private-only, syncs active members, revokes atomically on removal, and stays hidden from outsiders', async () => {
  const s = new Etnos(':memory:', 'https://etnos.example.org')
  try {
    const owner = s.provision('did:web:owner.example', 'Pengurus')
    const member = s.provision('did:web:member.example', 'Anggota')
    const outsider = s.provision('did:web:outsider.example', 'Tamu')

    const pub = s.createCommunity(owner.actor.id, 'Publik', 'Ruang publik', 'public', false, 'open')
    const priv = s.createCommunity(owner.actor.id, 'Privat', 'Ruang keluarga', 'hidden-private', false, 'invite')
    s.setMember(owner.actor.id, priv.id, member.actor.id, true, 'member')

    const handler = api(s)

    // Public community refuses AT Space activation.
    const pubFail = await handler(new Request(s.base + `/v1/communities/${pub.id}/at-space`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + owner.token },
      body: JSON.stringify({}),
    }))
    assert.equal(pubFail.status, 409)

    // Outsider gets 404 on private AT Space status.
    const hidden = await handler(new Request(s.base + `/v1/communities/${priv.id}/at-space`, {
      headers: { authorization: 'Bearer ' + outsider.token },
    }))
    assert.equal(hidden.status, 404)

    // Non-steward member cannot enable AT Space.
    const memberFail = await handler(new Request(s.base + `/v1/communities/${priv.id}/at-space`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + member.token },
      body: JSON.stringify({}),
    }))
    assert.equal(memberFail.status, 403)

    // Steward enables AT Space -> both owner and member synced.
    const enabled = await handler(new Request(s.base + `/v1/communities/${priv.id}/at-space`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + owner.token },
      body: JSON.stringify({}),
    }))
    assert.equal(enabled.status, 200)
    const space = (await enabled.json()) as { enabled: boolean; spaceUri: string; activeMembers: number; revokedMembers: number }
    assert.equal(space.enabled, true)
    assert.ok(space.spaceUri.startsWith('at://did:web:owner.example/space/com.atproto.memberspace/'))
    assert.equal(space.activeMembers, 2)
    assert.equal(space.revokedMembers, 0)

    // Removing the member in ETNOS atomically revokes their AT Space member row!
    s.setMember(owner.actor.id, priv.id, member.actor.id, false, 'member')
    const afterRemoval = await handler(new Request(s.base + `/v1/communities/${priv.id}/at-space`, {
      headers: { authorization: 'Bearer ' + owner.token },
    }))
    const updated = (await afterRemoval.json()) as { activeMembers: number; revokedMembers: number }
    assert.equal(updated.activeMembers, 1)
    assert.equal(updated.revokedMembers, 1)

    // Removed member immediately gets 404 reading AT Space status.
    const removedRead = await handler(new Request(s.base + `/v1/communities/${priv.id}/at-space`, {
      headers: { authorization: 'Bearer ' + member.token },
    }))
    assert.equal(removedRead.status, 404)

    // Steward revoking AT Space marks remaining members revoked.
    const revoked = await handler(new Request(s.base + `/v1/communities/${priv.id}/at-space/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + owner.token },
      body: JSON.stringify({}),
    }))
    assert.equal(revoked.status, 200)
    const revokedView = (await revoked.json()) as { enabled: boolean; state: string; activeMembers: number; revokedMembers: number }
    assert.equal(revokedView.enabled, false)
    assert.equal(revokedView.state, 'revoked')
    assert.equal(revokedView.activeMembers, 0)
    assert.equal(revokedView.revokedMembers, 2)
  } finally {
    s.close()
  }
})

test('ATProto Spaces Public Beta URI, Lembaga Authority DIDs, mixed channels, and honest Ring 1A vs 1B isolation', async () => {
  const home = new Etnos(':memory:', 'https://etnos.space')
  const node = new Etnos(':memory:', 'http://127.0.0.1:7442')
  try {
    const steward = home.provision('did:web:steward.example', 'Pengurus')
    const member = home.provision('did:web:anggota.example', 'Anggota')
    const outsider = home.provision('did:web:tamu.example', 'Tamu')

    const homeApi = api(home, { nodeMode: 'home' })
    const post = (path: string, token: string, body: unknown) =>
      homeApi(
        new Request(home.base + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token },
          body: JSON.stringify(body),
        }),
      )
    const get = (path: string, token?: string) =>
      homeApi(
        new Request(home.base + path, {
          headers: token ? { authorization: 'Bearer ' + token } : {},
        }),
      )

    // Create public Lembaga with mixed public & private channels.
    const grpRes = await post('/v1/groups', steward.token, {
      title: 'Abstraksi Papua',
      description: 'Lembaga riset dan perangkat lunak',
      kind: 'institution',
      visibility: 'public',
    })
    assert.equal(grpRes.status, 200)
    const grp = (await grpRes.json()) as { id: string }

    // Register Lembaga Authority DID (<lembaga>.etnos.space).
    const authRes = await post(`/v1/groups/${grp.id}/authority`, steward.token, {
      slug: 'abstraksi',
      custodyRing: '1A',
    })
    assert.equal(authRes.status, 200)
    const authority = (await authRes.json()) as { handle: string; authorityDid: string; custodyRing: string; provisioned: boolean }
    assert.equal(authority.handle, 'abstraksi.etnos.space')
    assert.equal(authority.authorityDid, 'did:web:abstraksi.etnos.space')
    assert.equal(authority.custodyRing, '1A')
    assert.equal(authority.provisioned, true)

    // Create one public channel and one hidden-private channel under the same Lembaga.
    const pubSp = await post(`/v1/groups/${grp.id}/spaces`, steward.token, {
      title: 'Forum Publik Abstraksi',
      description: 'Kanal terbuka untuk publik',
      visibility: 'public',
    })
    assert.equal(pubSp.status, 200)
    const privSp = await post(`/v1/groups/${grp.id}/spaces`, steward.token, {
      title: 'Ruang Kerja Internal',
      description: 'Kanal privat pengurus',
      visibility: 'hidden-private',
    })
    assert.equal(privSp.status, 200)
    const privRoom = (await privSp.json()) as { id: string; visibility: string }
    assert.equal(privRoom.visibility, 'hidden-private')
    home.setMember(steward.actor.id, privRoom.id, member.actor.id, true, 'member')

    // Enable ATProto Space Beta on the private room: automatically binds Lembaga Authority DID + managedspace + at:space/ URI.
    const enabledRes = await post(`/v1/communities/${privRoom.id}/at-space`, steward.token, { format: 'beta' })
    assert.equal(enabledRes.status, 200)
    const enabled = (await enabledRes.json()) as {
      spaceUri: string
      betaSpaceUri: string
      spaceType: string
      authorityDid: string
      ring: string
      hostedAiAllowed: boolean
      lembagaAuthority: { handle: string; authorityDid: string } | null
    }
    assert.ok(enabled.betaSpaceUri.startsWith('at:space/did:web:abstraksi.etnos.space/managedspace/'))
    assert.equal(enabled.spaceUri, enabled.betaSpaceUri)
    assert.equal(enabled.spaceType, 'managedspace')
    assert.equal(enabled.authorityDid, 'did:web:abstraksi.etnos.space')
    assert.equal(enabled.ring, '1A')
    assert.equal(enabled.hostedAiAllowed, false)
    assert.equal(enabled.lembagaAuthority?.handle, 'abstraksi.etnos.space')

    // Public visitor reading Lembaga page sees ONLY the public channel (zero private room leak), plus public authority metadata.
    const visitorPage = (await (await get(`/v1/groups/${grp.id}`)).json()) as {
      authority: { handle: string; authorityDid: string }
      spaces: Array<{ id: string; visibility: string; custodyRing: string | null; hostedAiAllowed: boolean }>
    }
    assert.equal(visitorPage.authority.handle, 'abstraksi.etnos.space')
    assert.equal(visitorPage.spaces.length, 1)
    assert.equal(visitorPage.spaces[0].visibility, 'public')
    assert.equal(visitorPage.spaces[0].custodyRing, null)

    // Member sees BOTH public and private channels, with private channel honestly tagged Ring 1A and hostedAiAllowed=false.
    const memberPage = (await (await get(`/v1/groups/${grp.id}`, member.token)).json()) as {
      spaces: Array<{ id: string; visibility: string; custodyRing: string | null; hostedAiAllowed: boolean; betaSpaceUri: string | null }>
    }
    assert.equal(memberPage.spaces.length, 2)
    const memberPriv = memberPage.spaces.find((x) => x.id === privRoom.id)!
    assert.equal(memberPriv.custodyRing, '1A')
    assert.equal(memberPriv.hostedAiAllowed, false)
    assert.ok(memberPriv.betaSpaceUri?.startsWith('at:space/did:web:abstraksi.etnos.space/managedspace/'))

    // Outsider cannot read private room metadata or AT space status.
    assert.equal((await get(`/v1/communities/${privRoom.id}`, outsider.token)).status, 404)
    assert.equal((await get(`/v1/communities/${privRoom.id}/at-space`, outsider.token)).status, 404)

    // Self-hosted Node Aksara (nodeMode='node') tags private rooms honestly as Ring 1B with hostedAiAllowed=false.
    const nodeOwner = node.provision('did:web:node-owner.example', 'Pengelola Node')
    const nodePriv = node.createCommunity(nodeOwner.actor.id, 'Arsip Privat', 'Catatan lembaga', 'hidden-private')
    const nodeApi = api(node, { nodeMode: 'node' })
    const nodeComm = (await (
      await nodeApi(
        new Request(node.base + `/v1/communities/${nodePriv.id}`, {
          headers: { authorization: 'Bearer ' + nodeOwner.token },
        }),
      )
    ).json()) as { custodyRing: string; hostedAiAllowed: boolean }
    assert.equal(nodeComm.custodyRing, '1B')
    assert.equal(nodeComm.hostedAiAllowed, false)
  } finally {
    home.close()
    node.close()
  }
})

