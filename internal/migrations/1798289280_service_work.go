package migrations

import (
	"ganigeorgiev.com/pocketbase/pocketbase/core"
	m "ganigeorgiev.com/pocketbase/pocketbase/migrations"
)

func init() {
	m.Register(func(app core.App) error {
		c, err := app.FindCollectionByNameOrId("systemd_services")
		if err != nil {
			return err
		}
		c.Fields.Add(&core.JSONField{Name: "work", MaxSize: 65536})
		return app.Save(c)
	}, func(app core.App) error {
		c, err := app.FindCollectionByNameOrId("systemd_services")
		if err != nil {
			return err
		}
		c.Fields.RemoveByName("work")
		return app.Save(c)
	})
}
