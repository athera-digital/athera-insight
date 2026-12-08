from etl import main


def test_main_runs(capsys):
    main()
    assert "etl" in capsys.readouterr().out
