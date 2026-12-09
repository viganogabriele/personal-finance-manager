type CsvRow =
  | { line: number; fields: string[] }
  | { line: number; error: 'malformed_csv' | 'unclosed_quote' };

export function detectCsvDelimiter(text: string) {
  // Spreadsheets saved with an Italian locale use ";" between fields: read the delimiter from the header line.
  const header = text.slice(0, text.search(/\r|\n|$/));
  return header.includes(';') && !header.includes(',') ? ';' : ',';
}

export function* readCsvRows(text: string, delimiter = detectCsvDelimiter(text)): Generator<CsvRow, void> {
  const input = text.replace(/^\uFEFF/, '');
  let line = 1;
  let rowLine = line;
  let fields: string[] = [];
  let field = '';
  let state: 'start' | 'unquoted' | 'quoted' | 'closed' | 'invalid' = 'start';

  for (let index = 0; index < input.length; index++) {
    const char = input[index];

    if (char === '\r' || char === '\n') {
      const newline = char === '\r' && input[index + 1] === '\n' ? '\r\n' : char;
      index += newline.length - 1;
      line++;

      if (state === 'quoted') {
        field += newline;
        continue;
      }

      if (state === 'invalid') {
        yield { line: rowLine, error: 'malformed_csv' };
      } else if (state !== 'start' || fields.length > 0) {
        yield { line: rowLine, fields: [...fields, field] };
      }
      rowLine = line;
      fields = [];
      field = '';
      state = 'start';
      continue;
    }

    if (state === 'invalid') {
      continue;
    }

    if (state === 'quoted') {
      if (char !== '"') {
        field += char;
      } else if (input[index + 1] === '"') {
        field += '"';
        index++;
      } else {
        state = 'closed';
      }
      continue;
    }

    if (char === delimiter) {
      fields.push(field);
      field = '';
      state = 'start';
    } else if (char === '"' && state === 'start') {
      state = 'quoted';
    } else if (char === '"' || state === 'closed') {
      state = 'invalid';
    } else {
      field += char;
      state = 'unquoted';
    }
  }

  if (state === 'quoted') {
    yield { line: rowLine, error: 'unclosed_quote' };
  } else if (state === 'invalid') {
    yield { line: rowLine, error: 'malformed_csv' };
  } else if (state !== 'start' || fields.length > 0) {
    yield { line: rowLine, fields: [...fields, field] };
  }
}
