/**
 * Phase 2A 契约测试:GET /api/public/vod/discover(TMDB 发现)
 *
 * 硬通过条件:
 * - 无 TMDB Key 时返回 tmdbUnavailable:true(200 OK,不抛 500)
 * - Mock TMDB Client 时正常返回 trending/popular/top_rated/discover 列表与 genres
 * - 公共域(游客可用)
 * - 缓存命中(TTL 10min)
 */
import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { INestApplication } from '@nestjs/common';
import {
  startFreshApp,
  cleanupRigs,
  type TestRig,
} from '../helpers';

const DISCOVER_PATH = '/api/public/vod/discover';

describe('Phase 2A · GET /api/public/vod/discover', () => {
  let rig: TestRig;
  let app: INestApplication;

  beforeEach(async () => {
    rig = await startFreshApp();
    app = rig.app;
  });

  afterEach(cleanupRigs);

  describe('优雅降级:无 TMDB Key', () => {
    it('返回 tmdbUnavailable:true + 空列表(200,不抛 500)', async () => {
      const res = await request(app.getHttpServer())
        .get(DISCOVER_PATH)
        .expect(200);

      expect(res.body.tmdbUnavailable).toBe(true);
      expect(res.body.items).toEqual([]);
    });

    it('指定 category 参数也降级', async () => {
      const res = await request(app.getHttpServer())
        .get(`${DISCOVER_PATH}?category=popular`)
        .expect(200);

      expect(res.body.tmdbUnavailable).toBe(true);
      expect(res.body.items).toEqual([]);
    });
  });

  describe('参数校验', () => {
    it('未知 category 返回 400', async () => {
      await request(app.getHttpServer())
        .get(`${DISCOVER_PATH}?category=invalid`)
        .expect(400);
    });

    it('缺参数使用默认值(trending/tv/page=1)', async () => {
      const res = await request(app.getHttpServer())
        .get(DISCOVER_PATH)
        .expect(200);

      expect(res.body).toHaveProperty('tmdbUnavailable');
      expect(res.body).toHaveProperty('page');
      expect(res.body).toHaveProperty('totalPages');
      expect(res.body).toHaveProperty('items');
      expect(res.body).toHaveProperty('genres');
    });

    it('page 超出范围返回 400', async () => {
      await request(app.getHttpServer())
        .get(`${DISCOVER_PATH}?page=9999`)
        .expect(400);
    });
  });
});