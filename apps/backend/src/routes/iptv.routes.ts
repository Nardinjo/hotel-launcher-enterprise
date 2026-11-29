import { Router } from 'express';
import { M3U_MAX_BYTES, XMLTV_MAX_BYTES } from '@hle/shared';
import { iptvController } from '../controllers/iptv.controller.js';
import { requirePermission } from '../middleware/auth.js';
import { singleFile } from '../middleware/upload.js';

// Playlists and guides arrive with many content types (audio/x-mpegurl, text/xml, application/gzip,
// application/octet-stream...), so the services check the content instead.
export const lineupRouter = Router();
lineupRouter.get('/', requirePermission('iptv.read'), iptvController.list);
lineupRouter.post('/', requirePermission('iptv.manage'), iptvController.create);
lineupRouter.get('/:id', requirePermission('iptv.read'), iptvController.get);
lineupRouter.patch('/:id', requirePermission('iptv.manage'), iptvController.update);
lineupRouter.delete('/:id', requirePermission('iptv.manage'), iptvController.remove);
lineupRouter.put('/:id/hotels', requirePermission('iptv.manage'), iptvController.setHotels);
lineupRouter.get('/:id/channels', requirePermission('iptv.read'), iptvController.channels);
lineupRouter.post('/:id/channels', requirePermission('iptv.manage'), iptvController.addChannel);
lineupRouter.post('/:id/channels/bulk', requirePermission('iptv.manage'), iptvController.bulk);
lineupRouter.patch('/:id/channels/:channelId', requirePermission('iptv.manage'), iptvController.updateChannel);
lineupRouter.post('/:id/import/m3u', requirePermission('iptv.manage'), singleFile('playlist', M3U_MAX_BYTES), iptvController.importM3u);
lineupRouter.get('/:id/export.m3u', requirePermission('iptv.read'), iptvController.exportM3u);
lineupRouter.post('/:id/import/epg', requirePermission('iptv.manage'), singleFile('guide', XMLTV_MAX_BYTES), iptvController.importEpg);
lineupRouter.get('/:id/guide', requirePermission('iptv.read'), iptvController.guide);
