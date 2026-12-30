import '../src/env.js'; // load .env before PrismaClient and SEED_* are read
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

async function main() {
  // Development sample data with published passwords: never in production.
  // Production bootstraps its first Owner with `npm run seed:owner` instead.
  if (process.env.NODE_ENV === 'production') {
    throw new Error('db:seed is for development only (it creates known passwords). Use `npm run seed:owner` in production.');
  }

  const prisma = new PrismaClient();

  try {
    // ── Owner User ──────────────────────────────────────
    const ownerEmail = process.env.SEED_OWNER_EMAIL || 'owner@metalworks.com';
    const ownerPassword = process.env.SEED_OWNER_PASSWORD || 'owner123456';

    const existingOwner = await prisma.user.findUnique({ where: { email: ownerEmail } });
    if (!existingOwner) {
      const ownerHash = await bcrypt.hash(ownerPassword, 12);
      const owner = await prisma.user.create({
        data: {
          name: 'Plant Owner',
          email: ownerEmail,
          passwordHash: ownerHash,
          role: 'owner',
          active: true,
        },
      });
      console.log(`✓ Owner created: ${owner.email} (${owner.id})`);
    } else {
      console.log(`✓ Owner already exists (${ownerEmail}), skipping.`);
    }

    // ── Viewer User ─────────────────────────────────────
    const viewerEmail = 'viewer@metalworks.com';
    const existingViewer = await prisma.user.findUnique({ where: { email: viewerEmail } });
    if (!existingViewer) {
      const viewerHash = await bcrypt.hash('viewer123456', 12);
      const viewer = await prisma.user.create({
        data: {
          name: 'Floor Viewer',
          email: viewerEmail,
          passwordHash: viewerHash,
          role: 'viewer',
          active: true,
        },
      });
      console.log(`✓ Viewer created: ${viewer.email} (${viewer.id})`);
    } else {
      console.log(`✓ Viewer already exists (${viewerEmail}), skipping.`);
    }

    // ── Sample Inventory Items ──────────────────────────
    const itemCount = await prisma.inventoryItem.count();
    if (itemCount === 0) {
      const items = await Promise.all([
        prisma.inventoryItem.create({
          data: { name: 'Aluminum Sheets 4x8', itemType: 'raw_material', unitOfMeasure: 'sheets', lowStockThreshold: 50 },
        }),
        prisma.inventoryItem.create({
          data: { name: 'Steel Rods 12mm', itemType: 'raw_material', unitOfMeasure: 'pieces', lowStockThreshold: 100 },
        }),
        prisma.inventoryItem.create({
          data: { name: 'Copper Wire Spool', itemType: 'raw_material', unitOfMeasure: 'spools', lowStockThreshold: 20 },
        }),
        prisma.inventoryItem.create({
          data: { name: 'Welding Gas Cylinder', itemType: 'raw_material', unitOfMeasure: 'cylinders', lowStockThreshold: 10 },
        }),
        prisma.inventoryItem.create({
          data: { name: 'Aluminum Frame Assembly', itemType: 'finished_good', unitOfMeasure: 'units', lowStockThreshold: 15 },
        }),
        prisma.inventoryItem.create({
          data: { name: 'Custom Metal Panel', itemType: 'finished_good', unitOfMeasure: 'panels', lowStockThreshold: 25 },
        }),
      ]);
      console.log(`✓ Created ${items.length} sample inventory items`);

      // Add initial stock movements for raw materials
      const owner = await prisma.user.findFirst({ where: { role: 'owner' } });
      if (owner) {
        const movements = await Promise.all([
          prisma.stockMovement.create({
            data: { itemId: items[0].id, movementType: 'receipt', quantity: 200, recordedBy: owner.id, referenceType: 'manual', notes: 'Initial stock load' },
          }),
          prisma.stockMovement.create({
            data: { itemId: items[1].id, movementType: 'receipt', quantity: 350, recordedBy: owner.id, referenceType: 'manual', notes: 'Initial stock load' },
          }),
          prisma.stockMovement.create({
            data: { itemId: items[2].id, movementType: 'receipt', quantity: 45, recordedBy: owner.id, referenceType: 'manual', notes: 'Initial stock load' },
          }),
          prisma.stockMovement.create({
            data: { itemId: items[3].id, movementType: 'receipt', quantity: 30, recordedBy: owner.id, referenceType: 'manual', notes: 'Initial stock load' },
          }),
          prisma.stockMovement.create({
            data: { itemId: items[4].id, movementType: 'receipt', quantity: 40, recordedBy: owner.id, referenceType: 'manual', notes: 'Initial finished goods' },
          }),
          prisma.stockMovement.create({
            data: { itemId: items[5].id, movementType: 'receipt', quantity: 60, recordedBy: owner.id, referenceType: 'manual', notes: 'Initial finished goods' },
          }),
        ]);
        console.log(`✓ Created ${movements.length} initial stock movements`);
      }
    } else {
      console.log(`✓ Inventory items already exist (${itemCount}), skipping.`);
    }

    // ── Sample Customer ─────────────────────────────────
    const customerCount = await prisma.customer.count();
    if (customerCount === 0) {
      const customers = await Promise.all([
        prisma.customer.create({
          data: { name: 'Apex Construction LLC', contactInfo: 'john@apexconstruction.com | (555) 123-4567' },
        }),
        prisma.customer.create({
          data: { name: 'MetroFrame Industries', contactInfo: 'orders@metroframe.com | (555) 987-6543' },
        }),
        prisma.customer.create({
          data: { name: 'SkyBuild Partners', contactInfo: 'procurement@skybuild.com | (555) 456-7890' },
        }),
      ]);
      console.log(`✓ Created ${customers.length} sample customers`);
    } else {
      console.log(`✓ Customers already exist (${customerCount}), skipping.`);
    }

    // ── Sample Orders ───────────────────────────────────
    const orderCount = await prisma.order.count();
    let orders: any[] = [];
    if (orderCount === 0) {
      const owner = await prisma.user.findFirst({ where: { role: 'owner' } });
      const customers = await prisma.customer.findMany();
      const finishedGoods = await prisma.inventoryItem.findMany({ where: { itemType: 'finished_good' } });

      if (owner && customers.length > 0 && finishedGoods.length > 0) {
        orders = await Promise.all([
          prisma.order.create({
            data: {
              customerId: customers[0].id,
              createdBy: owner.id,
              requestedDeliveryDate: new Date(Date.now() + 14 * 86400000), // 14 days from now
              status: 'Received',
              lineItems: {
                create: [
                  { finishedGoodId: finishedGoods[0].id, quantity: 100, specNotes: 'Standard finish' }
                ]
              }
            }
          }),
          prisma.order.create({
            data: {
              customerId: customers[1].id,
              createdBy: owner.id,
              requestedDeliveryDate: new Date(Date.now() + 21 * 86400000), // 21 days from now
              status: 'InProduction', // Maps to "In Production" in DB via Prisma schema mapping
              lineItems: {
                create: [
                  { finishedGoodId: finishedGoods[1].id, quantity: 50, specNotes: 'Custom color match required' }
                ]
              }
            }
          })
        ]);
        console.log(`✓ Created ${orders.length} sample orders`);
      }
    } else {
      orders = await prisma.order.findMany();
      console.log(`✓ Orders already exist (${orderCount}), skipping.`);
    }

    // ── Sample Jobs ─────────────────────────────────────
    const jobCount = await prisma.job.count();
    if (jobCount === 0) {
      const owner = await prisma.user.findFirst({ where: { role: 'owner' } });
      const finishedGoods = await prisma.inventoryItem.findMany({ where: { itemType: 'finished_good' } });
      
      if (owner && finishedGoods.length > 0) {
        const jobs = await Promise.all([
          prisma.job.create({
            data: {
              description: 'Produce 100 Aluminum Frame Assemblies for Apex Construction',
              targetQuantity: 100,
              targetCompletionDate: new Date(Date.now() + 10 * 86400000),
              createdBy: owner.id,
              finishedGoodId: finishedGoods[0].id,
              orderId: orders.length > 0 ? orders[0].id : undefined,
              status: 'Pending',
            }
          }),
          prisma.job.create({
            data: {
              description: 'Fabricate 50 Custom Metal Panels for MetroFrame',
              targetQuantity: 50,
              targetCompletionDate: new Date(Date.now() + 15 * 86400000),
              createdBy: owner.id,
              finishedGoodId: finishedGoods[1].id,
              orderId: orders.length > 1 ? orders[1].id : undefined,
              status: 'InProgress',
            }
          }),
          prisma.job.create({
            data: {
              description: 'Speculative stock build for Custom Metal Panels',
              targetQuantity: 75,
              targetCompletionDate: new Date(Date.now() + 5 * 86400000),
              createdBy: owner.id,
              finishedGoodId: finishedGoods[1].id,
              status: 'Pending',
            }
          })
        ]);
        console.log(`✓ Created ${jobs.length} sample jobs`);
      }
    } else {
      console.log(`✓ Jobs already exist (${jobCount}), skipping.`);
    }

    // ── Status history ──────────────────────────────────
    // Give seeded rows the audit trail the app writes (NFR-2.3): a creation event,
    // then one for the current status if it isn't the initial one.
    const unloggedOrders = await prisma.order.findMany({ where: { statusEvents: { none: {} } } });
    for (const order of unloggedOrders) {
      await prisma.orderStatusEvent.create({ data: { orderId: order.id, toStatus: 'Received', changedBy: order.createdBy, changedAt: order.createdAt } });
      if (order.status !== 'Received') {
        await prisma.orderStatusEvent.create({
          data: { orderId: order.id, fromStatus: 'Received', toStatus: order.status, changedBy: order.createdBy, changedAt: new Date(order.createdAt.getTime() + 1) },
        });
      }
    }
    const unloggedJobs = await prisma.job.findMany({ where: { statusEvents: { none: {} } } });
    for (const job of unloggedJobs) {
      await prisma.jobStatusEvent.create({ data: { jobId: job.id, toStatus: 'Pending', changedBy: job.createdBy, changedAt: job.createdAt } });
      if (job.status !== 'Pending') {
        await prisma.jobStatusEvent.create({
          data: { jobId: job.id, fromStatus: 'Pending', toStatus: job.status, changedBy: job.createdBy, changedAt: new Date(job.createdAt.getTime() + 1) },
        });
      }
    }
    if (unloggedOrders.length + unloggedJobs.length > 0) {
      console.log(`✓ Recorded status history for ${unloggedOrders.length} orders and ${unloggedJobs.length} jobs`);
    }

    console.log('\n🏭 Database seeded successfully!\n');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});
