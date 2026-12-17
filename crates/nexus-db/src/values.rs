//! Conversión entre JSON (IPC de Tauri) y valores SQLite.
//!
//! Codificación acordada con el cliente TypeScript:
//! - `null`, número (entero o real), cadena: directos.
//! - Entero de 64 bits fuera del rango seguro de JS: `{"$int": "123..."}`.
//! - Blob: `{"$blob": [0, 255, ...]}`.
use crate::error::{DbError, DbResult};
use rusqlite::types::{Value as SqlValue, ValueRef};
use serde_json::{Map, Number, Value};

pub type Row = Map<String, Value>;

/// Mayor entero que JavaScript representa sin pérdida (2^53 - 1).
const MAX_SAFE_INT: i64 = 9_007_199_254_740_991;

pub fn param_from_json(value: &Value) -> DbResult<SqlValue> {
    match value {
        Value::Null => Ok(SqlValue::Null),
        Value::String(s) => Ok(SqlValue::Text(s.clone())),
        Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                Ok(SqlValue::Integer(i))
            } else if n.is_u64() {
                Err(DbError::invalid("Entero fuera de rango; usa {\"$int\": \"...\"}"))
            } else {
                n.as_f64()
                    .map(SqlValue::Real)
                    .ok_or_else(|| DbError::invalid("Número no representable"))
            }
        }
        Value::Object(o) if o.len() == 1 => {
            if let Some(Value::String(s)) = o.get("$int") {
                s.parse::<i64>()
                    .map(SqlValue::Integer)
                    .map_err(|_| DbError::invalid("$int no es un entero de 64 bits"))
            } else if let Some(Value::Array(items)) = o.get("$blob") {
                let mut bytes = Vec::with_capacity(items.len());
                for item in items {
                    let b = item
                        .as_u64()
                        .and_then(|n| u8::try_from(n).ok())
                        .ok_or_else(|| DbError::invalid("$blob debe contener bytes (0..255)"))?;
                    bytes.push(b);
                }
                Ok(SqlValue::Blob(bytes))
            } else {
                Err(DbError::invalid("Parámetro no soportado"))
            }
        }
        _ => Err(DbError::invalid("Parámetro no soportado (usa null, número, texto, $int o $blob)")),
    }
}

pub fn params_from_json(values: &[Value]) -> DbResult<Vec<SqlValue>> {
    values.iter().map(param_from_json).collect()
}

pub fn value_to_json(value: ValueRef<'_>) -> Value {
    match value {
        ValueRef::Null => Value::Null,
        ValueRef::Integer(i) if (-MAX_SAFE_INT..=MAX_SAFE_INT).contains(&i) => Value::Number(i.into()),
        ValueRef::Integer(i) => {
            let mut m = Map::new();
            m.insert("$int".into(), Value::String(i.to_string()));
            Value::Object(m)
        }
        ValueRef::Real(f) => Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
        ValueRef::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => {
            let mut m = Map::new();
            m.insert(
                "$blob".into(),
                Value::Array(b.iter().map(|x| Value::Number((*x).into())).collect()),
            );
            Value::Object(m)
        }
    }
}
