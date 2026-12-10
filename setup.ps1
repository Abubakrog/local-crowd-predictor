# One-time setup: install packages, build the timetable, seed history, train the model.
pip install -r requirements.txt
python -m db.build_db --fresh
python -m scripts.seed_history
python -m worker.nightly
Push-Location web; npm install; Pop-Location
