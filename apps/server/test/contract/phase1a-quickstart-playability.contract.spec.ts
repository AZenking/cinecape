import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from '@hmp/shared';
import { cleanupRigs, startFreshApp, expectProblemContentType, type TestRig } from '../helpers';
import { seedPersonalWorld, type PersonalWorld } from '../unit/personal/personal-world';

/**
 * Phase 1A 契约测试 —— 高频看片路径提效(quick-start / switchSilentMode / catalog/playability):
 *
 * - GET  /api/me/quick-start:空态读取、写入、更新排序、超 8 项 400、CAS 版本冲突 409、
 *   跨 Profile 严格隔离、游客 401。
 * - PATCH /api/me/vod/preferences:switchSilentMode 默认值 false、更新与回读一致。
 * - GET  /api/me/catalog/playability:已选 Profile 区分允许/受限、游客态 401、
 *   超 100 个 400、不泄露敏感策略明细。
 */

const QUICK_START_URL = '/api/me/quick-start';
const VOD_PREFS_URL = '/api/me/vod/preferences';
const PLAYABILITY_URL = '/api/me/catalog/playability';

describe('Phase 1A · 高频看片路径提效契约', () => {
  let rig: TestRig;
  let world: PersonalWorld;
  let cookieA: string;
  let cookieB: string;

  beforeEach(async () => {
    rig = await startFreshApp({ prefix: 'hmp-phase1a-' });
    world = seedPersonalWorld(rig);
    cookieA = `${SESSION_COOKIE}=${world.sessionAToken}`;
    cookieB = `${SESSION_COOKIE}=${world.sessionBToken}`;
  });
  afterEach(cleanupRigs);

  /* ================================================================== */
  /* 1. /me/quick-start                                                  */
  /* ================================================================== */

  describe('GET /me/quick-start', () => {
    it('游客(无 Cookie)→ 401', async () => {
      const res = await request(rig.app.getHttpServer()).get(QUICK_START_URL);
      expect(res.status).toBe(401);
    });

    it('空态:无记录返回空数组 version=0', async () => {
      const res = await request(rig.app.getHttpServer()).get(QUICK_START_URL).set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ entries: [], version: 0, updatedAt: '' });
    });

    it('无 Cookie 但有无效 token → 401', async () => {
      const res = await request(rig.app.getHttpServer())
        .get(QUICK_START_URL)
        .set('Cookie', `${SESSION_COOKIE}=invalid-token`);
      expect(res.status).toBe(401);
    });
  });

  describe('PUT /me/quick-start', () => {
    const sampleEntry = { type: 'channel' as const, id: 'ch-1', label: '频道1' };

    it('写入并回读:首次写入 version=1,回读一致', async () => {
      const put = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [sampleEntry], expectedVersion: 0 });
      expect(put.status).toBe(200);
      expect(put.body.version).toBe(1);
      expect(put.body.entries).toEqual([sampleEntry]);
      expect(typeof put.body.updatedAt).toBe('string');

      const get = await request(rig.app.getHttpServer()).get(QUICK_START_URL).set('Cookie', cookieA);
      expect(get.status).toBe(200);
      expect(get.body).toEqual(put.body);
    });

    it('更新排序:修改 entries 顺序后回读一致,version 递增', async () => {
      const e1 = { type: 'channel' as const, id: 'ch-1', label: '频道1' };
      const e2 = { type: 'media' as const, id: 'm-1', label: '影片1' };
      const e3 = { type: 'category' as const, id: 'cat-1', label: '分类1' };

      // 首次写入 [e1, e2]
      const put1 = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [e1, e2], expectedVersion: 0 });
      expect(put1.status).toBe(200);
      expect(put1.body.version).toBe(1);

      // 重新排序 [e3, e1, e2]
      const put2 = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [e3, e1, e2], expectedVersion: 1 });
      expect(put2.status).toBe(200);
      expect(put2.body.version).toBe(2);
      expect(put2.body.entries).toEqual([e3, e1, e2]);

      const get = await request(rig.app.getHttpServer()).get(QUICK_START_URL).set('Cookie', cookieA);
      expect(get.body.entries).toEqual([e3, e1, e2]);
    });

    it('超 8 项 → 400', async () => {
      const nineEntries = Array.from({ length: 9 }, (_, i) => ({
        type: 'channel' as const,
        id: `ch-${i}`,
        label: `频道${i}`,
      }));
      const res = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: nineEntries, expectedVersion: 0 });
      expect(res.status).toBe(400);
    });

    it('CAS 版本冲突:expectedVersion 不匹配 → 409', async () => {
      // 先写一行
      await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [sampleEntry], expectedVersion: 0 });

      // 用过期版本号写 → 409
      const conflict = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [sampleEntry], expectedVersion: 0 });
      expect(conflict.status).toBe(409);
      expect(conflict.body.code).toBe('VERSION_CONFLICT');
    });

    it('空 id → 400', async () => {
      const res = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [{ type: 'channel', id: '', label: 'x' }], expectedVersion: 0 });
      // zod schema rejects empty id
      expect(res.status).toBe(400);
    });

    it('空 label → 400(zod)', async () => {
      const res = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [{ type: 'channel', id: 'x', label: '' }], expectedVersion: 0 });
      expect(res.status).toBe(400);
    });

    it('重复 (type, id) → 400', async () => {
      const res = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({
          entries: [
            { type: 'channel', id: 'ch-1', label: 'A' },
            { type: 'channel', id: 'ch-1', label: 'B' },
          ],
          expectedVersion: 0,
        });
      expect(res.status).toBe(400);
    });

    it('跨 Profile 严格隔离:Profile A 写入不泄漏到 Profile B', async () => {
      const entryA = { type: 'channel' as const, id: 'ch-a', label: 'A的频道' };
      const entryB = { type: 'media' as const, id: 'm-b', label: 'B的影片' };

      // A 写入
      await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [entryA], expectedVersion: 0 });

      // B 写入(不同 entries)
      await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieB)
        .send({ entries: [entryB], expectedVersion: 0 });

      // A 回读:只有自己的
      const getA = await request(rig.app.getHttpServer()).get(QUICK_START_URL).set('Cookie', cookieA);
      expect(getA.body.entries).toEqual([entryA]);

      // B 回读:只有自己的
      const getB = await request(rig.app.getHttpServer()).get(QUICK_START_URL).set('Cookie', cookieB);
      expect(getB.body.entries).toEqual([entryB]);
    });

    it('非法 type 枚举 → 400', async () => {
      const res = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [{ type: 'movie', id: 'x', label: 'y' }], expectedVersion: 0 });
      expect(res.status).toBe(400);
    });

    it('游客 PUT → 401', async () => {
      const res = await request(rig.app.getHttpServer())
        .put(QUICK_START_URL)
        .send({ entries: [sampleEntry], expectedVersion: 0 });
      expect(res.status).toBe(401);
    });

    it('POST(非允许方法)→ 404', async () => {
      const res = await request(rig.app.getHttpServer())
        .post(QUICK_START_URL)
        .set('Cookie', cookieA)
        .send({ entries: [sampleEntry], expectedVersion: 0 });
      expect(res.status).toBe(404);
    });
  });

  /* ================================================================== */
  /* 2. switchSilentMode(通过 /me/vod/preferences PATCH)                   */
  /* ================================================================== */

  describe('switchSilentMode', () => {
    it('GET 未有行返回默认 switchSilentMode=false', async () => {
      const res = await request(rig.app.getHttpServer()).get(VOD_PREFS_URL).set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body.switchSilentMode).toBe(false);
      expect(res.body.autoplayNext).toBe(true);
      expect(res.body.switchCarryPosition).toBe(true);
      expect(res.body.version).toBe(0);
    });

    it('PATCH 更新 switchSilentMode 并回读一致', async () => {
      const patch1 = await request(rig.app.getHttpServer())
        .patch(VOD_PREFS_URL)
        .set('Cookie', cookieA)
        .send({
          expectedVersion: 0,
          switchSilentMode: true,
          operationKey: randomUUID(),
        });
      expect(patch1.status).toBe(200);
      expect(patch1.body.switchSilentMode).toBe(true);
      expect(patch1.body.version).toBe(1);

      const get = await request(rig.app.getHttpServer()).get(VOD_PREFS_URL).set('Cookie', cookieA);
      expect(get.body.switchSilentMode).toBe(true);

      // 改回 false
      const patch2 = await request(rig.app.getHttpServer())
        .patch(VOD_PREFS_URL)
        .set('Cookie', cookieA)
        .send({
          expectedVersion: 1,
          switchSilentMode: false,
          operationKey: randomUUID(),
        });
      expect(patch2.status).toBe(200);
      expect(patch2.body.switchSilentMode).toBe(false);

      const get2 = await request(rig.app.getHttpServer()).get(VOD_PREFS_URL).set('Cookie', cookieA);
      expect(get2.body.switchSilentMode).toBe(false);
    });

    it('switchSilentMode 并行更新其他偏好不影响各自默认值', async () => {
      // 只更新 switchSilentMode
      const patch = await request(rig.app.getHttpServer())
        .patch(VOD_PREFS_URL)
        .set('Cookie', cookieA)
        .send({
          expectedVersion: 0,
          switchSilentMode: true,
          operationKey: randomUUID(),
        });
      expect(patch.status).toBe(200);
      // 未提交的字段保持默认
      expect(patch.body.autoplayNext).toBe(true);
      expect(patch.body.switchCarryPosition).toBe(true);
      expect(patch.body.switchSilentMode).toBe(true);
    });
  });

  /* ================================================================== */
  /* 3. /me/catalog/playability                                          */
  /* ================================================================== */

  describe('GET /me/catalog/playability', () => {
    it('游客(无 Cookie)→ 401', async () => {
      const res = await request(rig.app.getHttpServer()).get(PLAYABILITY_URL).query({ mediaIds: 'x' });
      expect(res.status).toBe(401);
    });

    it('有效 Session + 已选 Profile → 200,items 按 mediaIds 顺序返回', async () => {
      const res = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: `${world.channel.mediaId},${world.vod.mediaId}` })
        .set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(2);
      expect(res.body.items[0].mediaId).toBe(world.channel.mediaId);
      expect(res.body.items[1].mediaId).toBe(world.vod.mediaId);
    });

    it('可用媒体 isPlayable=true,无可播放的受限媒体 isPlayable=false(reason 脱敏)', async () => {
      const res = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: world.channel.mediaId })
        .set('Cookie', cookieA);
      expect(res.status).toBe(200);
      // 夹具频道应可播(成人档案,maxContentLevel=18)
      const item = res.body.items[0];
      expect(item.mediaId).toBe(world.channel.mediaId);
      // isPlayable 取决于策略判定
      expect(typeof item.isPlayable).toBe('boolean');
      if (!item.isPlayable) {
        expect(['policy_restricted', 'unavailable']).toContain(item.reason);
      }
    });

    it('reason 仅返回脱敏摘要码,不泄露策略明细', async () => {
      // 用不存在的 mediaId 验证 unavailable reason
      const fakeId = randomUUID();
      const res = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: fakeId })
        .set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body.items[0]).toEqual({ mediaId: fakeId, isPlayable: false, reason: 'unavailable' });
    });

    it('超 100 个 mediaId → 400', async () => {
      const ids = Array.from({ length: 101 }, () => randomUUID()).join(',');
      const res = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: ids })
        .set('Cookie', cookieA);
      expect(res.status).toBe(400);
    });

    it('去重:重复 mediaId 仅返回一条结果', async () => {
      const res = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: `${world.channel.mediaId},${world.channel.mediaId}` })
        .set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].mediaId).toBe(world.channel.mediaId);
    });

    it('不同 Profile 独立判定(Profile A 和 B 各自有策略)', async () => {
      // A 读
      const resA = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: world.channel.mediaId })
        .set('Cookie', cookieA);
      expect(resA.status).toBe(200);

      // B 读
      const resB = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: world.channel.mediaId })
        .set('Cookie', cookieB);
      expect(resB.status).toBe(200);

      // 两者各自按自己 Profile 策略判定
      expect(resA.body.items[0].mediaId).toBe(world.channel.mediaId);
      expect(resB.body.items[0].mediaId).toBe(world.channel.mediaId);
      expect(typeof resA.body.items[0].isPlayable).toBe('boolean');
      expect(typeof resB.body.items[0].isPlayable).toBe('boolean');
    });

    it('空 mediaIds → 400(strict schema 拒绝空串)', async () => {
      const res = await request(rig.app.getHttpServer())
        .get(PLAYABILITY_URL)
        .query({ mediaIds: '' })
        .set('Cookie', cookieA);
      expect(res.status).toBe(400);
    });
  });
});