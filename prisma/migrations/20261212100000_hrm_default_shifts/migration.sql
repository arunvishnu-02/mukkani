-- Starting shifts from the owner's note. Only added when no shift of that name exists; nobody is put on a shift automatically.
INSERT INTO "Shift" ("id", "name", "startTime", "endTime") VALUES
  (gen_random_uuid(), 'Kitchen', '03:00', '08:00'),
  (gen_random_uuid(), 'Delivery', '05:45', '09:00'),
  (gen_random_uuid(), 'Sales', '10:00', '18:00'),
  (gen_random_uuid(), 'Corporation (preparation)', '10:00', '15:00')
ON CONFLICT ("name") DO NOTHING;
