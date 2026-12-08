#!/usr/bin/env python3
"""Builds M5a_dryrun.sql (a single DO block, always rolled back) from the migration files + the test template."""
import re, pathlib
d = pathlib.Path(__file__).parent
def body(f):
    t = (d / f).read_text()
    t = re.sub(r'^\s*(begin|commit);\s*$', '', t, flags=re.M | re.I)
    assert '$dry$' not in t and '$e$' not in t
    return t
tpl = (d / 'M5a_dryrun.template.sql').read_text()
out = (tpl.replace('--@@M5A1@@', body('M5a1_migration.sql'))
          .replace('--@@M5A2@@', body('M5a2_migration.sql'))
          .replace('--@@ENABLE@@', body('M5a3_enable_writes.sql')))
out = out.replace('@@STMT@@', '8s')
(d / 'M5a_dryrun.sql').write_text(out)
print('M5a_dryrun.sql', len(out), 'bytes')
