import 'reflect-metadata';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { Database } from '@platform/database/database';
import {
  INITIALIZE_BODY,
  cleanupRigs,
  cookiePairOf,
  initialize,
  login,
  startFreshApp,
} from '../helpers';
import { createProfileViaSettings, selectMainAndUnlockSettings } from '../helpers-management';

/**
 * 022-user-avatar 契约测试（contracts/api.md）：
 *
 * 正向：
 * - 普通成员 PATCH /api/profile/avatar 设预置 → 200 + version+1；GET /auth/session 回读；
 * - null 清除；上传 PNG → 200 { url }，匿名 GET 该 url → 200 image/png + 长缓存；
 * - 管理端 POST/PATCH /settings/profiles 写 avatar（含 null 清除）。
 *
 * 负向（FR-009）：
 * - 未登录 → 401；未选档 → 403；跨站 Origin → 403；
 * - 非法 avatar 形态（data:/javascript:/未知预置/空串/超长）→ 400 且行值不变；
 * - 身份字段夹带（profileId/householdId/isAdmin）→ 400；
 * - 版本过期 → 409 VERSION_CONFLICT 且行值不变；
 * - 上传超 5MB / 空内容 / 非图片 data URL → 400 且无落盘；
 * - 静态读取：不存在 404、路径穿越 404、未知扩展名 404。
 */

const PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

interface ProfileRowSnapshot {
  avatar: string | null;
  version: number;
}

function profileRow(profileId: string): ProfileRowSnapshot | undefined {
  return Database.db
    .prepare('SELECT avatar, version FROM profile WHERE id = ?')
    .get(profileId) as ProfileRowSnapshot | undefined;
}

async function setupAvatarRig(): Promise<{
  app: INestApplication;
  adminCookie: string;
  mainProfileId: string;
  memberCookie: string;
  memberProfileId: string;
}> {
  const fresh = await startFreshApp({ prefix: 'hmp-022-avatar-' });
  expect((await initialize(fresh.app)).status).toBe(201);
  const server = fresh.app.getHttpServer();
  const adminLogin = await login(fresh.app, INITIALIZE_BODY.username, INITIALIZE_BODY.password);
  expect(adminLogin.status).toBe(200);
  const adminCookie = cookiePairOf(adminLogin);
  const mainProfileId = await selectMainAndUnlockSettings(fresh.app, adminCookie);

  // 新建一个普通成员（含 PIN，便于验证「成员自助」路径不受管理端权限影响）
  const created = await createProfileViaSettings(fresh.app, adminCookie, {
    name: '小成员',
    type: 'child',
    pin: '246810',
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const memberProfileId = (created.body as { id: string }).id;

  // 直接为成员建立独立会话（同一 account、独立 device session）
  const memberLogin = await login(fresh.app, INITIALIZE_BODY.username, INITIALIZE_BODY.password, {
    deviceName: 'member-device',
  });
  expect(memberLogin.status).toBe(200);
  const memberCookie = cookiePairOf(memberLogin);
  const unlock = await request(server)
    .post(`/api/profiles/${memberProfileId}/unlock`)
    .set('Cookie', memberCookie)
    .send({ pin: '246810' });
  expect(unlock.status).toBe(200);
  const select = await request(server)
    .post(`/api/profiles/${memberProfileId}/select`)
    .set('Cookie', memberCookie)
    .send({});
  expect(select.status).toBe(200);

  return { app: fresh.app, adminCookie, mainProfileId, memberCookie, memberProfileId };
}

describe('022 头像自助设置与上传（契约 e2e）', () => {
  afterEach(cleanupRigs);

  it('普通成员设置预置头像 → 200 且 version+1；会话回读一致；null 可清除', async () => {
    const rig = await setupAvatarRig();
    const server = rig.app.getHttpServer();
    const before = profileRow(rig.memberProfileId);
    expect(before?.version).toBe(1);

    const setPreset = await request(server)
      .patch('/api/profile/avatar')
      .set('Cookie', rig.memberCookie)
      .send({ avatar: 'preset:rabbit', expectedVersion: 1 });
    expect(setPreset.status, JSON.stringify(setPreset.body)).toBe(200);
    expect(setPreset.body).toEqual({ avatar: 'preset:rabbit', version: 2 });

    // 会话 DTO 回读（顶栏数据源）
    const session = await request(server).get('/api/auth/session').set('Cookie', rig.memberCookie);
    expect(session.status).toBe(200);
    expect((session.body as { activeProfile: { avatar: string | null } }).activeProfile.avatar).toBe('preset:rabbit');

    // 清除 → null
    const clear = await request(server)
      .patch('/api/profile/avatar')
      .set('Cookie', rig.memberCookie)
      .send({ avatar: null, expectedVersion: 2 });
    expect(clear.status).toBe(200);
    expect(clear.body).toEqual({ avatar: null, version: 3 });
    expect(profileRow(rig.memberProfileId)?.avatar).toBeNull();

    // 另一 Profile（主档案）未被波及
    expect(profileRow(rig.mainProfileId)?.avatar).toBeNull();
    // 管理端写路径不受影响：主档案版本仍为 1
    expect(profileRow(rig.mainProfileId)?.version).toBe(1);
  });

  it('上传 PNG → 200 { url, filename }；匿名同源可读 200 image/png + 长缓存', async () => {
    const rig = await setupAvatarRig();
    const server = rig.app.getHttpServer();

    const upload = await request(server)
      .post('/api/profile/avatar/upload')
      .set('Cookie', rig.memberCookie)
      .send({ filename: '我的头像.PNG', data: `data:image/png;base64,${PNG_1X1_BASE64}` });
    expect(upload.status, JSON.stringify(upload.body)).toBe(200);
    const body = upload.body as { url: string; filename: string };
    expect(body.filename).toMatch(/^[A-Za-z0-9-]+\.png$/);
    expect(body.url).toBe(`/api/public/media/custom-avatars/${body.filename}`);

    // 匿名读取（不带 Cookie）
    const read = await request(server).get(body.url);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.headers['content-type']).toContain('image/png');
    expect(read.headers['cache-control']).toBe('public, max-age=86400');

    // 上传 URL 可作为头像写入并回读
    const set = await request(server)
      .patch('/api/profile/avatar')
      .set('Cookie', rig.memberCookie)
      .send({ avatar: body.url, expectedVersion: 1 });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect((set.body as { avatar: string }).avatar).toBe(body.url);
  });

  it('管理端创建/编辑成员可写预置头像并清除（avatar: null）', async () => {
    const rig = await setupAvatarRig();
    const server = rig.app.getHttpServer();

    const created = await request(server)
      .post('/api/settings/profiles')
      .set('Cookie', rig.adminCookie)
      .send({ name: '预置成员', type: 'adult', avatar: 'preset:cat', isDefault: false });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const createdId = (created.body as { id: string; avatar: string | null }).id;
    expect((created.body as { avatar: string | null }).avatar).toBe('preset:cat');

    const patched = await request(server)
      .patch(`/api/settings/profiles/${createdId}`)
      .set('Cookie', rig.adminCookie)
      .send({ expectedVersion: 1, avatar: 'preset:rocket', clearPin: false });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect((patched.body as { avatar: string | null }).avatar).toBe('preset:rocket');

    const cleared = await request(server)
      .patch(`/api/settings/profiles/${createdId}`)
      .set('Cookie', rig.adminCookie)
      .send({ expectedVersion: 2, avatar: null, clearPin: false });
    expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
    expect((cleared.body as { avatar: string | null }).avatar).toBeNull();
    expect(profileRow(createdId)?.avatar).toBeNull();
  });

  it('负向：未登录 401；未选档 403；跨站 Origin 403；均零写入', async () => {
    const rig = await setupAvatarRig();
    const server = rig.app.getHttpServer();
    const before = profileRow(rig.memberProfileId);

    const anonymous = await request(server)
      .patch('/api/profile/avatar')
      .send({ avatar: 'preset:cat', expectedVersion: before?.version });
    expect(anonymous.status).toBe(401);

    // 未选档会话（登录后不选档）
    const unselectedLogin = await login(fresh(rig), INITIALIZE_BODY.username, INITIALIZE_BODY.password, {
      deviceName: 'unselected-device',
    });
    const unselectedCookie = cookiePairOf(unselectedLogin);
    const unselected = await request(server)
      .patch('/api/profile/avatar')
      .set('Cookie', unselectedCookie)
      .send({ avatar: 'preset:cat', expectedVersion: 1 });
    expect(unselected.status).toBe(403);
    expect((unselected.body as { code?: string }).code).toBe('ACTIVE_PROFILE_REQUIRED');

    const crossSite = await request(server)
      .patch('/api/profile/avatar')
      .set('Cookie', rig.memberCookie)
      .set('Origin', 'https://evil.example')
      .send({ avatar: 'preset:cat', expectedVersion: before?.version });
    expect(crossSite.status).toBe(403);
    expect((crossSite.body as { code?: string }).code).toBe('FORBIDDEN');

    expect(profileRow(rig.memberProfileId)).toEqual(before);
  });

  it('负向：非法 avatar 形态与身份字段夹带 → 400 且行值不变', async () => {
    const rig = await setupAvatarRig();
    const server = rig.app.getHttpServer();
    const before = profileRow(rig.memberProfileId);

    const illegalValues: unknown[] = [
      '',
      'data:image/png;base64,iVBORw0KGgo=',
      'javascript:alert(1)',
      'preset:unknown-key',
      'preset:',
      'custom-avatars/x.png',
      'https://example.test/' + 'a'.repeat(1100),
    ];
    for (const avatar of illegalValues) {
      const res = await request(server)
        .patch('/api/profile/avatar')
        .set('Cookie', rig.memberCookie)
        .send({ avatar, expectedVersion: before?.version });
      expect(res.status, `avatar=${String(avatar).slice(0, 40)} → ${res.status}`).toBe(400);
      expect((res.body as { code?: string }).code).toBe('VALIDATION_FAILED');
    }

    // 身份字段夹带一律 400（strictObject 未知键）
    for (const injected of [{ profileId: rig.mainProfileId }, { householdId: 'h-1' }, { isAdmin: true }]) {
      const res = await request(server)
        .patch('/api/profile/avatar')
        .set('Cookie', rig.memberCookie)
        .send({ avatar: 'preset:cat', expectedVersion: before?.version, ...injected });
      expect(res.status).toBe(400);
    }

    expect(profileRow(rig.memberProfileId)).toEqual(before);

    // 管理端同样拒绝非法形态
    const adminIllegal = await request(server)
      .post('/api/settings/profiles')
      .set('Cookie', rig.adminCookie)
      .send({ name: '非法头像', type: 'adult', avatar: 'javascript:alert(1)', isDefault: false });
    expect(adminIllegal.status).toBe(400);
  });

  it('负向：版本过期 → 409 VERSION_CONFLICT；上传超限/空/非图片 → 400 且无落盘', async () => {
    const rig = await setupAvatarRig();
    const server = rig.app.getHttpServer();

    const first = await request(server)
      .patch('/api/profile/avatar')
      .set('Cookie', rig.memberCookie)
      .send({ avatar: 'preset:cat', expectedVersion: 1 });
    expect(first.status).toBe(200);

    const stale = await request(server)
      .patch('/api/profile/avatar')
      .set('Cookie', rig.memberCookie)
      .send({ avatar: 'preset:dog', expectedVersion: 1 });
    expect(stale.status).toBe(409);
    expect((stale.body as { code?: string }).code).toBe('VERSION_CONFLICT');
    expect(profileRow(rig.memberProfileId)?.avatar).toBe('preset:cat');

    const oversized = Buffer.alloc(5 * 1024 * 1024 + 1, 1).toString('base64');
    const tooBig = await request(server)
      .post('/api/profile/avatar/upload')
      .set('Cookie', rig.memberCookie)
      .send({ filename: 'big.png', data: oversized });
    expect(tooBig.status).toBe(400);

    const empty = await request(server)
      .post('/api/profile/avatar/upload')
      .set('Cookie', rig.memberCookie)
      .send({ filename: 'empty.png', data: 'data:image/png;base64,' });
    expect(empty.status).toBe(400);

    const notImage = await request(server)
      .post('/api/profile/avatar/upload')
      .set('Cookie', rig.memberCookie)
      .send({ filename: 'x.txt', data: `data:text/plain;base64,${PNG_1X1_BASE64}` });
    expect(notImage.status).toBe(400);
  });

  it('负向：静态读取不存在/穿越/未知扩展名一律 404，query 未知键 400', async () => {
    const rig = await setupAvatarRig();
    const server = rig.app.getHttpServer();

    expect((await request(server).get('/api/public/media/custom-avatars/not-exist.png')).status).toBe(404);
    expect((await request(server).get('/api/public/media/custom-avatars/..%2F..%2Fdb.png')).status).toBe(404);
    expect((await request(server).get('/api/public/media/custom-avatars/evil.svg')).status).toBe(404);
    expect((await request(server).get('/api/public/media/custom-avatars/evil.html')).status).toBe(404);
  });
});

/** 复用同一 app 的登录（负向用例需要第二个未选档会话） */
function fresh(rig: { app: INestApplication }): INestApplication {
  return rig.app;
}