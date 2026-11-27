CREATE TABLE `web_receipt_state` (
  `owner` text NOT NULL,
  `kind` text NOT NULL,
  `id` text NOT NULL,
  `revision` integer NOT NULL,
  `data` text NOT NULL,
  PRIMARY KEY(`owner`, `kind`, `id`)
);
