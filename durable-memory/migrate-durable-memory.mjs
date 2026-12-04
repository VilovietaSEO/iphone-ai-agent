export function migrateDurableMemory(database) {
  database.exec(`
    create table durable_facts(
      id integer primary key,
      fact text not null,
      fact_key text not null,
      kind text not null check (kind in ('fact', 'preference', 'commitment', 'decision', 'relationship')),
      status text not null default 'current' check (status in ('current', 'superseded', 'done')),
      source text not null check (source in ('chat', 'packet')),
      quote text,
      first_turn integer,
      last_turn integer,
      observed_at integer not null,
      supersedes integer references durable_facts(id) on delete set null,
      recalled integer not null default 0,
      last_recalled_at integer,
      check ((source = 'packet' and quote is null and first_turn is null and last_turn is null)
          or (source = 'chat' and quote is not null and first_turn is not null and last_turn is not null
              and first_turn > 0 and last_turn >= first_turn))
    );
    create unique index durable_current_fact on durable_facts(fact_key) where status = 'current';
    create index durable_supersedes on durable_facts(supersedes);
    create virtual table durable_facts_fts using fts5(fact, quote, content='durable_facts', content_rowid='id');
    insert into durable_facts_fts(durable_facts_fts, rank) values ('secure-delete', 1);
    create trigger durable_facts_insert after insert on durable_facts begin
      insert into durable_facts_fts(rowid, fact, quote) values (new.id, new.fact, new.quote);
    end;
    create trigger durable_facts_delete after delete on durable_facts begin
      insert into durable_facts_fts(durable_facts_fts, rowid, fact, quote) values ('delete', old.id, old.fact, old.quote);
    end;
    create trigger durable_facts_update after update of fact, quote on durable_facts begin
      insert into durable_facts_fts(durable_facts_fts, rowid, fact, quote) values ('delete', old.id, old.fact, old.quote);
      insert into durable_facts_fts(rowid, fact, quote) values (new.id, new.fact, new.quote);
    end;
    create table meta(key text primary key, value text not null);
  `);
}
