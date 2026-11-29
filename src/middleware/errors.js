function notFound(req, res) {
  res.status(404).json({ error: "Trazeni resurs nije pronaden." });
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  if (error.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Tijelo zahtjeva nije ispravan JSON." });
  }
  if (error.name === "ValidationError") {
    return res.status(400).json({ error: error.message });
  }
  if (error.name === "CastError") {
    return res.status(400).json({ error: "Neispravan identifikator." });
  }
  if (error.code === 11000) {
    return res.status(409).json({ error: "Korisnicko ime ili kod igre vec postoji." });
  }

  console.error(error);
  return res.status(500).json({ error: "Doslo je do greske na serveru." });
}

module.exports = { notFound, errorHandler };
