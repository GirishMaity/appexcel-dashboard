import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const email = process.env.SEED_SUPERVISOR_EMAIL!.toLowerCase();
  const password = process.env.SEED_SUPERVISOR_PASSWORD!;
  await prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, name: "Appexcel Supervisor", role: "SUPERVISOR", passwordHash: await bcrypt.hash(password, 10) },
  });
  await prisma.source.upsert({ where: { name: "Manual upload" }, update: {}, create: { name: "Manual upload", kind: "UPLOAD" } });
  console.log(`Seeded supervisor ${email}`);
}

main().finally(() => prisma.$disconnect());
