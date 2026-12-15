const prisma = require('../config/prisma');

// Never throws: audit failures must not break the request.
async function audit(req, action, entity, entityId, meta) {
  try {
    await prisma.auditLog.create({
      data: {
        actorType: req && req.user ? req.user.role.toUpperCase() : 'SYSTEM',
        actorId: req && req.user ? req.user.id : null,
        action,
        entity: entity || null,
        entityId: entityId || null,
        meta: meta || undefined,
        ip: req ? req.ip : null,
      },
    });
  } catch (err) {
    console.error('audit log failed:', err.message);
  }
}

async function auditAs(actorType, actorId, action, entity, entityId, meta, ip) {
  try {
    await prisma.auditLog.create({
      data: { actorType, actorId: actorId || null, action, entity: entity || null, entityId: entityId || null, meta: meta || undefined, ip: ip || null },
    });
  } catch (err) {
    console.error('audit log failed:', err.message);
  }
}

module.exports = { audit, auditAs };
