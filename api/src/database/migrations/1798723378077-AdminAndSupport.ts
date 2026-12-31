import { MigrationInterface, QueryRunner } from 'typeorm';

export class AdminAndSupport1798723378077 implements MigrationInterface {
  name = 'AdminAndSupport1798723378077';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "page_views" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "path" character varying(300) NOT NULL, "visitorHash" character(32) NOT NULL, "referrerHost" character varying(200), "country" character(2), "device" character varying(16), "signedIn" boolean NOT NULL DEFAULT false, CONSTRAINT "PK_3b1047277a9c2a8cfd618787671" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_1b60bfae2d7d9031b914c466d0" ON "page_views"  ("visitorHash", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_72e1c729a5408f7da7c744689b" ON "page_views"  ("createdAt") `,
    );
    await queryRunner.query(
      `CREATE TABLE "support_tickets" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "userId" uuid NOT NULL, "subject" character varying(200) NOT NULL, "category" character varying(32) NOT NULL DEFAULT 'other', "status" character varying(16) NOT NULL DEFAULT 'open', "lastMessageAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_942e8d8f5df86100471d2324643" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_96a9634d18c388a42d288858cc" ON "support_tickets"  ("status", "lastMessageAt") `,
    );
    await queryRunner.query(
      `CREATE TABLE "support_messages" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "ticketId" uuid NOT NULL, "authorId" uuid, "fromStaff" boolean NOT NULL DEFAULT false, "body" text NOT NULL, CONSTRAINT "PK_2aa37479e71ef29cbf4dba2b1a2" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6ea9200e64f7172a68dfdc0e25" ON "support_messages"  ("ticketId", "createdAt") `,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_platform_role_enum" AS ENUM('user', 'admin')`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ADD "platformRole" "public"."users_platform_role_enum" NOT NULL DEFAULT 'user'`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_tickets" ADD CONSTRAINT "FK_8679e2ff150ff0e253189ca0253" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_messages" ADD CONSTRAINT "FK_219aab1e47674b144d2094cfa1f" FOREIGN KEY ("ticketId") REFERENCES "support_tickets"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_messages" ADD CONSTRAINT "FK_ce37a200fa0eb5d0a89f665a85b" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "support_messages" DROP CONSTRAINT "FK_ce37a200fa0eb5d0a89f665a85b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_messages" DROP CONSTRAINT "FK_219aab1e47674b144d2094cfa1f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "support_tickets" DROP CONSTRAINT "FK_8679e2ff150ff0e253189ca0253"`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "platformRole"`);
    await queryRunner.query(`DROP TYPE "public"."users_platform_role_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6ea9200e64f7172a68dfdc0e25"`,
    );
    await queryRunner.query(`DROP TABLE "support_messages"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_96a9634d18c388a42d288858cc"`,
    );
    await queryRunner.query(`DROP TABLE "support_tickets"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_72e1c729a5408f7da7c744689b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_1b60bfae2d7d9031b914c466d0"`,
    );
    await queryRunner.query(`DROP TABLE "page_views"`);
  }
}
