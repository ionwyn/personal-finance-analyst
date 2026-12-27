-- Setup links made on the Team page are listed with the other changes to access.
ALTER TYPE "AccessAuditAction" ADD VALUE 'INVITED' AFTER 'GRANTED';
