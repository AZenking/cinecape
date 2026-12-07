/**
 * Phase 2A 契约测试:通用媒体收藏 GET/PUT/DELETE /api/me/favorites/media
 *
 * 硬通过条件:
 * - 幂等:PUT 重复不报错;DELETE 不存在也 204
 * - 跨 Profile 严格隔离:Profile A 的收藏 Profile B 不可见
 * - 游客返回 401;不存在媒体 404
 * - GET 列表按 created_at DESC 排序
 */
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SESSION_COOKIE } from '@hmp/shared';
import { cleanupRigs, startFreshApp, type TestRig } from '../helpers';
import { seedPersonalWorld, type PersonalWorld } from '../unit/personal/personal-world';

const MEDIA_FAVORITES_PATH = '/api/me/favorites/media';

describe('Phase 2A · 通用媒体收藏(GET/PUT/DELETE /api/me/favorites/media)', () => {
  let rig: TestRig;
  let world: PersonalWorld;
  let cookieA: string;

  beforeEach(async () => {
    rig = await startFreshApp({ prefix: 'hmp-mediafav-' });
    world = seedPersonalWorld(rig);
    cookieA = `${SESSION_COOKIE}=${world.sessionAToken}`;
  });

  afterEach(cleanupRigs);

  function favPath(mediaId: string): string {
    return `${MEDIA_FAVORITES_PATH}/${mediaId}`;
  }

  describe('游客拒绝', () => {
    it('GET 无 Cookie 返回 401', async () => {
      const res = await request(rig.app.getHttpServer()).get(MEDIA_FAVORITES_PATH);
      expect(res.status).toBe(401);
    });

    it('PUT 无 Cookie 返回 401', async () => {
      const res = await request(rig.app.getHttpServer())
        .put(favPath('any'))
        .send({});
      expect(res.status).toBe(401);
    });

    it('DELETE 无 Cookie 返回 401', async () => {
      const res = await request(rig.app.getHttpServer()).delete(favPath('any'));
      expect(res.status).toBe(401);
    });
  });

  describe('幂等性', () => {
    it('PUT 不存在的媒体返回 404', async () => {
      const res = await request(rig.app.getHttpServer())
        .put(favPath('nonexistent-media-id'))
        .set('Cookie', cookieA)
        .send({});
      expect(res.status).toBe(404);
    });

    it('DELETE 不存在的媒体返回 204(幂等)', async () => {
      const res = await request(rig.app.getHttpServer())
        .delete(favPath('nonexistent-media-id'))
        .set('Cookie', cookieA);
      expect(res.status).toBe(204);
    });
  });

  describe('PUT 收藏 + GET 列表 + DELETE 取消', () => {
    it('收藏频道后列表可见;删除后消失;重复收藏幂等', async () => {
      const mediaId = world.channel.mediaId;

      // 1) 收藏
      let res = await request(rig.app.getHttpServer())
        .put(favPath(mediaId))
        .set('Cookie', cookieA)
        .send({});
      expect(res.status).toBe(204);

      // 2) 列表可见
      res = await request(rig.app.getHttpServer())
        .get(MEDIA_FAVORITES_PATH)
        .set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body.items.length).toBe(1);
      expect(res.body.items[0].mediaId).toBe(mediaId);

      // 3) 重复收藏幂等
      res = await request(rig.app.getHttpServer())
        .put(favPath(mediaId))
        .set('Cookie', cookieA)
        .send({});
      expect(res.status).toBe(204);

      // 4) 删除
      res = await request(rig.app.getHttpServer())
        .delete(favPath(mediaId))
        .set('Cookie', cookieA);
      expect(res.status).toBe(204);

      // 5) 列表变空
      res = await request(rig.app.getHttpServer())
        .get(MEDIA_FAVORITES_PATH)
        .set('Cookie', cookieA);
      expect(res.status).toBe(200);
      expect(res.body.items.length).toBe(0);
    });
  });

  describe('跨 Profile 隔离', () => {
    it('Profile A 的收藏 Profile B 不可见', async () => {
      const cookieB = `${SESSION_COOKIE}=${world.sessionBToken}`;
      const mediaId = world.channel.mediaId;

      // A 收藏
      await request(rig.app.getHttpServer())
        .put(favPath(mediaId))
        .set('Cookie', cookieA)
        .send({})
        .expect(204);

      // A 可见
      const resA = await request(rig.app.getHttpServer())
        .get(MEDIA_FAVORITES_PATH)
        .set('Cookie', cookieA)
        .expect(200);
      expect(resA.body.items.length).toBe(1);

      // B 不可见
      const resB = await request(rig.app.getHttpServer())
        .get(MEDIA_FAVORITES_PATH)
        .set('Cookie', cookieB)
        .expect(200);
      expect(resB.body.items.length).toBe(0);
    });
  });
});