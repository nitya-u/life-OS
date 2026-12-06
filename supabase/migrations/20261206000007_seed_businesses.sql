-- Nitya's businesses and their email domains (confirmed 6 Dec 2026).
update public.businesses set domains = '{umat.in}' where slug = 'personal';
insert into public.businesses (slug, name, domains) values
  ('social-sherpa', 'Social Sherpa', '{sherpa.social}'),
  ('prospicience', 'Prospicience', '{prospicience.in}'),
  ('aeries-studio', 'Aeries Studio', '{aeries.studio}'),
  ('shepherd-knight', 'Shepherd Knight', '{shepherd-knight.com}'),
  ('ved-consultancy', 'Ved Consultancy', '{ved.us}')
on conflict (slug) do nothing;
